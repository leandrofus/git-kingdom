package github

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"time"
)

var (
	ErrNotFound    = errors.New("github resource not found")
	ErrRateLimited = errors.New("github api rate limit exceeded")
)

type RateLimitError struct {
	RetryAfter time.Duration
}

func (e *RateLimitError) Error() string {
	return fmt.Sprintf("github rate limit exceeded (retry after %s)", e.RetryAfter)
}

func (e *RateLimitError) Unwrap() error {
	return ErrRateLimited
}

type UserProfile struct {
	ID          int64     `json:"id"`
	Login       string    `json:"login"`
	Name        string    `json:"name"`
	AvatarURL   string    `json:"avatar_url"`
	PublicRepos int       `json:"public_repos"`
	Followers   int       `json:"followers"`
	CreatedAt   time.Time `json:"created_at"`
}

type Repository struct {
	ID              int64     `json:"id"`
	Name            string    `json:"name"`
	FullName        string    `json:"full_name"`
	Private         bool      `json:"private"`
	Archived        bool      `json:"archived"`
	Fork            bool      `json:"fork"`
	Language        string    `json:"language"`
	StargazersCount int       `json:"stargazers_count"`
	ForksCount      int       `json:"forks_count"`
	OpenIssuesCount int       `json:"open_issues_count"`
	Size            int       `json:"size"`
	CreatedAt       time.Time `json:"created_at"`
	UpdatedAt       time.Time `json:"updated_at"`
	PushedAt        time.Time `json:"pushed_at"`
}

type ActivitySummary struct {
	RecentCommits int
	OpenPRs       int
	MergedPRs     int
	ClosedIssues  int
}

type SnapshotData struct {
	Profile  UserProfile
	Repos    []Repository
	Activity ActivitySummary
}

type Client struct {
	httpClient   *http.Client
	apiBaseURL   string
	oauthBaseURL string
	fallbackTok  string
}

func NewClient(fallbackToken string) *Client {
	return &Client{
		httpClient:   &http.Client{Timeout: 15 * time.Second},
		apiBaseURL:   "https://api.github.com",
		oauthBaseURL: "https://github.com",
		fallbackTok:  fallbackToken,
	}
}

// FetchUserSnapshot gathers a user's profile, repositories, and recent activity.
// When token is non-empty and includePrivate is true, it uses the authenticated /user/repos endpoint.
func (c *Client) FetchUserSnapshot(ctx context.Context, username, token string, includePrivate bool) (*SnapshotData, error) {
	tok := token
	if tok == "" {
		tok = c.fallbackTok
	}

	profile, err := c.getUserProfile(ctx, username, tok)
	if err != nil {
		return nil, err
	}

	var repos []Repository
	if token != "" && includePrivate {
		repos, err = c.listAuthenticatedRepos(ctx, token)
	} else {
		repos, err = c.listPublicRepos(ctx, profile.Login, tok)
	}
	if err != nil {
		return nil, err
	}

	// Sort deterministically by importance (stars desc, pushed_at desc, name asc)
	sort.Slice(repos, func(i, j int) bool {
		if repos[i].StargazersCount != repos[j].StargazersCount {
			return repos[i].StargazersCount > repos[j].StargazersCount
		}
		if !repos[i].PushedAt.Equal(repos[j].PushedAt) {
			return repos[i].PushedAt.After(repos[j].PushedAt)
		}
		return repos[i].Name < repos[j].Name
	})

	activity := c.fetchRecentActivity(ctx, profile.Login, tok)

	return &SnapshotData{
		Profile:  *profile,
		Repos:    repos,
		Activity: activity,
	}, nil
}

// ExchangeCode exchanges a GitHub OAuth code for an access token.
func (c *Client) ExchangeCode(ctx context.Context, clientID, clientSecret, code, redirectURI string) (string, error) {
	form := url.Values{}
	form.Set("client_id", clientID)
	form.Set("client_secret", clientSecret)
	form.Set("code", code)
	if redirectURI != "" {
		form.Set("redirect_uri", redirectURI)
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.oauthBaseURL+"/login/oauth/access_token", strings.NewReader(form.Encode()))
	if err != nil {
		return "", err
	}
	req.Header.Set("Accept", "application/json")
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()

	var payload struct {
		AccessToken string `json:"access_token"`
		Error       string `json:"error"`
		ErrorDesc   string `json:"error_description"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&payload); err != nil {
		return "", err
	}
	if payload.Error != "" || payload.AccessToken == "" {
		return "", fmt.Errorf("github oauth exchange failed: %s %s", payload.Error, payload.ErrorDesc)
	}
	return payload.AccessToken, nil
}

// GetAuthenticatedUser fetches /user for an OAuth access token.
func (c *Client) GetAuthenticatedUser(ctx context.Context, token string) (*UserProfile, error) {
	var profile UserProfile
	if err := c.doJSON(ctx, http.MethodGet, c.apiBaseURL+"/user", token, &profile); err != nil {
		return nil, err
	}
	return &profile, nil
}

func (c *Client) getUserProfile(ctx context.Context, username, token string) (*UserProfile, error) {
	var profile UserProfile
	u := fmt.Sprintf("%s/users/%s", c.apiBaseURL, url.PathEscape(username))
	if err := c.doJSON(ctx, http.MethodGet, u, token, &profile); err != nil {
		return nil, err
	}
	return &profile, nil
}

func (c *Client) listPublicRepos(ctx context.Context, username, token string) ([]Repository, error) {
	var repos []Repository
	u := fmt.Sprintf("%s/users/%s/repos?per_page=100&sort=pushed&type=owner", c.apiBaseURL, url.PathEscape(username))
	if err := c.doJSON(ctx, http.MethodGet, u, token, &repos); err != nil {
		return nil, err
	}
	return repos, nil
}

func (c *Client) listAuthenticatedRepos(ctx context.Context, token string) ([]Repository, error) {
	var repos []Repository
	u := fmt.Sprintf("%s/user/repos?per_page=100&sort=pushed&affiliation=owner", c.apiBaseURL)
	if err := c.doJSON(ctx, http.MethodGet, u, token, &repos); err != nil {
		return nil, err
	}
	return repos, nil
}

func (c *Client) fetchRecentActivity(ctx context.Context, username, token string) ActivitySummary {
	var events []struct {
		Type    string `json:"type"`
		Payload struct {
			Size        int    `json:"size"`
			Action      string `json:"action"`
			PullRequest *struct {
				Merged bool `json:"merged"`
			} `json:"pull_request"`
		} `json:"payload"`
	}

	u := fmt.Sprintf("%s/users/%s/events/public?per_page=100", c.apiBaseURL, url.PathEscape(username))
	if err := c.doJSON(ctx, http.MethodGet, u, token, &events); err != nil {
		// Activity events are best-effort so we don't fail the whole sync.
		return ActivitySummary{}
	}

	var summary ActivitySummary
	for _, ev := range events {
		switch ev.Type {
		case "PushEvent":
			if ev.Payload.Size > 0 {
				summary.RecentCommits += ev.Payload.Size
			} else {
				summary.RecentCommits++
			}
		case "PullRequestEvent":
			if ev.Payload.Action == "opened" || ev.Payload.Action == "reopened" {
				summary.OpenPRs++
			} else if ev.Payload.Action == "closed" && ev.Payload.PullRequest != nil && ev.Payload.PullRequest.Merged {
				summary.MergedPRs++
			}
		case "IssuesEvent":
			if ev.Payload.Action == "closed" {
				summary.ClosedIssues++
			}
		}
	}
	return summary
}

func (c *Client) doJSON(ctx context.Context, method, targetURL, token string, out any) error {
	req, err := http.NewRequestWithContext(ctx, method, targetURL, nil)
	if err != nil {
		return err
	}
	req.Header.Set("Accept", "application/vnd.github+json")
	req.Header.Set("User-Agent", "git-kingdoms/0.1")
	req.Header.Set("X-GitHub-Api-Version", "2022-11-28")
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}

	resp, err := c.httpClient.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()

	if resp.StatusCode == http.StatusNotFound {
		return ErrNotFound
	}
	if resp.StatusCode == http.StatusForbidden || resp.StatusCode == http.StatusTooManyRequests {
		if resp.Header.Get("X-RateLimit-Remaining") == "0" || resp.StatusCode == http.StatusTooManyRequests {
			retry := 60 * time.Second
			if resetRaw := resp.Header.Get("X-RateLimit-Reset"); resetRaw != "" {
				if ts, err := strconv.ParseInt(resetRaw, 10, 64); err == nil {
					if d := time.Until(time.Unix(ts, 0)); d > 0 {
						retry = d
					}
				}
			}
			return &RateLimitError{RetryAfter: retry}
		}
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		body, _ := io.ReadAll(io.LimitReader(resp.Body, 512))
		return fmt.Errorf("github api status %d: %s", resp.StatusCode, strings.TrimSpace(string(body)))
	}

	return json.NewDecoder(resp.Body).Decode(out)
}
