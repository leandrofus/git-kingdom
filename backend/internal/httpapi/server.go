package httpapi

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/git-kingdoms/backend/internal/config"
	"github.com/git-kingdoms/backend/internal/crypto"
	"github.com/git-kingdoms/backend/internal/db"
	"github.com/git-kingdoms/backend/internal/github"
	"github.com/git-kingdoms/backend/internal/sim"
	"github.com/git-kingdoms/backend/internal/store"
)

const (
	sessionCookieName    = "gk_session"
	oauthStateCookieName = "gk_oauth_state"
	appVersion           = "0.1.0"
)

type ctxKey int

const (
	ctxKeyRequest ctxKey = iota
)

// RequestContextMiddleware attaches *http.Request to context for strict handlers that inspect cookies.
func RequestContextMiddleware() StrictMiddlewareFunc {
	return func(f StrictHandlerFunc, operationID string) StrictHandlerFunc {
		return func(ctx context.Context, w http.ResponseWriter, r *http.Request, request any) (any, error) {
			ctx = context.WithValue(ctx, ctxKeyRequest, r)
			return f(ctx, w, r, request)
		}
	}
}

func requestFromCtx(ctx context.Context) *http.Request {
	r, _ := ctx.Value(ctxKeyRequest).(*http.Request)
	return r
}

type Server struct {
	cfg   config.Config
	store *store.Store
	gh    *github.Client
}

func NewServer(cfg config.Config, st *store.Store, gh *github.Client) *Server {
	return &Server{
		cfg:   cfg,
		store: st,
		gh:    gh,
	}
}

// Custom response objects for redirects and cookie updates.
type redirectWithCookies struct {
	location string
	cookies  []*http.Cookie
}

func (r redirectWithCookies) write(w http.ResponseWriter) error {
	for _, c := range r.cookies {
		http.SetCookie(w, c)
	}
	w.Header().Set("Location", r.location)
	w.WriteHeader(http.StatusFound)
	return nil
}

func (r redirectWithCookies) VisitStartGitHubLoginResponse(w http.ResponseWriter) error {
	return r.write(w)
}

func (r redirectWithCookies) VisitHandleGitHubCallbackResponse(w http.ResponseWriter) error {
	return r.write(w)
}

type logoutClearCookieResponse struct {
	cookie *http.Cookie
}

func (r logoutClearCookieResponse) VisitLogoutResponse(w http.ResponseWriter) error {
	http.SetCookie(w, r.cookie)
	w.WriteHeader(http.StatusNoContent)
	return nil
}

func (s *Server) GetHealth(ctx context.Context, _ GetHealthRequestObject) (GetHealthResponseObject, error) {
	return GetHealth200JSONResponse{
		Status:  "ok",
		Version: appVersion,
		Time:    time.Now().UTC(),
	}, nil
}

func (s *Server) GetAuthStatus(ctx context.Context, _ GetAuthStatusRequestObject) (GetAuthStatusResponseObject, error) {
	resp := AuthStatusResponse{
		Authenticated: false,
		OauthEnabled:  s.cfg.OAuthEnabled(),
	}
	if sess, ok := s.currentSession(ctx); ok {
		resp.Authenticated = true
		name := sess.Name
		resp.User = &AuthUser{
			Id:             sess.ID,
			Login:          sess.Login,
			Name:           &name,
			AvatarUrl:      sess.AvatarUrl,
			IncludePrivate: sess.IncludePrivate != 0,
		}
	}
	return GetAuthStatus200JSONResponse(resp), nil
}

func (s *Server) StartGitHubLogin(ctx context.Context, _ StartGitHubLoginRequestObject) (StartGitHubLoginResponseObject, error) {
	if !s.cfg.OAuthEnabled() {
		return StartGitHubLogin503JSONResponse{
			Code:    "oauth_not_configured",
			Message: "GitHub OAuth is not configured on this server. Public username mode is still available.",
		}, nil
	}

	state, err := crypto.RandomHex(16)
	if err != nil {
		return nil, err
	}

	params := url.Values{}
	params.Set("client_id", s.cfg.GitHubClientID)
	params.Set("redirect_uri", s.cfg.GitHubCallbackURL)
	params.Set("scope", "read:user repo")
	params.Set("state", state)

	return redirectWithCookies{
		location: "https://github.com/login/oauth/authorize?" + params.Encode(),
		cookies: []*http.Cookie{
			{
				Name:     oauthStateCookieName,
				Value:    state,
				Path:     "/",
				HttpOnly: true,
				Secure:   s.cfg.CookieSecure,
				SameSite: http.SameSiteLaxMode,
				MaxAge:   600,
			},
		},
	}, nil
}

func (s *Server) HandleGitHubCallback(ctx context.Context, req HandleGitHubCallbackRequestObject) (HandleGitHubCallbackResponseObject, error) {
	if !s.cfg.OAuthEnabled() {
		return HandleGitHubCallback400JSONResponse{
			Code:    "oauth_not_configured",
			Message: "GitHub OAuth is not configured.",
		}, nil
	}

	httpReq := requestFromCtx(ctx)
	if httpReq == nil {
		return HandleGitHubCallback400JSONResponse{Code: "invalid_request", Message: "Missing HTTP request context."}, nil
	}

	stateCookie, err := httpReq.Cookie(oauthStateCookieName)
	if err != nil || stateCookie.Value == "" || stateCookie.Value != req.Params.State {
		return HandleGitHubCallback400JSONResponse{
			Code:    "invalid_oauth_state",
			Message: "OAuth state mismatch or expired.",
		}, nil
	}

	accessToken, err := s.gh.ExchangeCode(ctx, s.cfg.GitHubClientID, s.cfg.GitHubClientSec, req.Params.Code, s.cfg.GitHubCallbackURL)
	if err != nil {
		return HandleGitHubCallback400JSONResponse{
			Code:    "oauth_exchange_failed",
			Message: "Could not exchange GitHub OAuth code.",
		}, nil
	}

	profile, err := s.gh.GetAuthenticatedUser(ctx, accessToken)
	if err != nil {
		return HandleGitHubCallback400JSONResponse{
			Code:    "github_profile_failed",
			Message: "Could not fetch authenticated GitHub user.",
		}, nil
	}

	encToken, err := crypto.Encrypt(s.cfg.TokenEncKey, []byte(accessToken))
	if err != nil {
		return nil, err
	}

	user, err := s.store.Queries.UpsertUser(ctx, db.UpsertUserParams{
		GithubID:       profile.ID,
		Login:          profile.Login,
		Name:           profile.Name,
		AvatarUrl:      profile.AvatarURL,
		AccessTokenEnc: encToken,
		IncludePrivate: 1,
	})
	if err != nil {
		return nil, err
	}

	sessionID, err := crypto.RandomHex(32)
	if err != nil {
		return nil, err
	}
	expiresAt := time.Now().UTC().Add(30 * 24 * time.Hour)
	if err := s.store.Queries.CreateSession(ctx, db.CreateSessionParams{
		ID:        sessionID,
		UserID:    user.ID,
		ExpiresAt: expiresAt.Format(time.RFC3339Nano),
	}); err != nil {
		return nil, err
	}

	redirectTarget := strings.TrimRight(s.cfg.FrontendURL, "/") + "/?u=" + url.QueryEscape(profile.Login)
	return redirectWithCookies{
		location: redirectTarget,
		cookies: []*http.Cookie{
			{
				Name:     oauthStateCookieName,
				Value:    "",
				Path:     "/",
				HttpOnly: true,
				Secure:   s.cfg.CookieSecure,
				SameSite: http.SameSiteLaxMode,
				MaxAge:   -1,
			},
			{
				Name:     sessionCookieName,
				Value:    sessionID,
				Path:     "/",
				HttpOnly: true,
				Secure:   s.cfg.CookieSecure,
				SameSite: http.SameSiteLaxMode,
				Expires:  expiresAt,
			},
		},
	}, nil
}

func (s *Server) Logout(ctx context.Context, _ LogoutRequestObject) (LogoutResponseObject, error) {
	if r := requestFromCtx(ctx); r != nil {
		if c, err := r.Cookie(sessionCookieName); err == nil && c.Value != "" {
			_ = s.store.Queries.DeleteSession(ctx, c.Value)
		}
	}
	return logoutClearCookieResponse{
		cookie: &http.Cookie{
			Name:     sessionCookieName,
			Value:    "",
			Path:     "/",
			HttpOnly: true,
			Secure:   s.cfg.CookieSecure,
			SameSite: http.SameSiteLaxMode,
			MaxAge:   -1,
		},
	}, nil
}

func (s *Server) GetKingdom(ctx context.Context, req GetKingdomRequestObject) (GetKingdomResponseObject, error) {
	username := strings.TrimSpace(req.Username)
	lang := langOrDefault(req.Params.Lang)
	targetYear := 0
	if req.Params.Year != nil {
		targetYear = *req.Params.Year
	}

	row, err := s.store.Queries.GetKingdomByUsername(ctx, username)
	if err == nil {
		syncedAt, _ := time.Parse(time.RFC3339Nano, row.LastSyncedAt)
		nextSyncAt, _ := time.Parse(time.RFC3339Nano, row.NextSyncAvailableAt)
		if time.Since(syncedAt) < s.cfg.CacheTTL {
			// If viewing a specific historical year, re-simulate instantly from cached raw snapshot (0 GitHub calls!)
			if targetYear > 0 && row.RawSnapshotJson != "" {
				var rawSnap github.SnapshotData
				if uErr := json.Unmarshal([]byte(row.RawSnapshotJson), &rawSnap); uErr == nil {
					histWorld := sim.Simulate(sim.SimulationInput{
						Snapshot:         rawSnap,
						HidePrivateNames: row.PrivacyMode != 0,
						TargetYear:       targetYear,
						Now:              syncedAt,
					})
					return GetKingdom200JSONResponse(mapWorldToAPI(histWorld, syncedAt, nextSyncAt, lang)), nil
				}
			}
			var world sim.WorldState
			if uErr := json.Unmarshal([]byte(row.LatestStateJson), &world); uErr == nil {
				return GetKingdom200JSONResponse(mapWorldToAPI(world, syncedAt, nextSyncAt, lang)), nil
			}
		}
	} else if !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}

	// Cache miss or stale: sync on demand
	world, syncedAt, nextSyncAt, syncErr := s.performSync(ctx, username, false, true, targetYear)
	if syncErr != nil {
		if errors.Is(syncErr, github.ErrNotFound) {
			return GetKingdom404JSONResponse{
				Code:    "user_not_found",
				Message: fmt.Sprintf("GitHub user %q was not found.", username),
			}, nil
		}
		var rlErr *github.RateLimitError
		if errors.As(syncErr, &rlErr) {
			secs := int(rlErr.RetryAfter.Seconds())
			return GetKingdom429JSONResponse{
				Code:              "github_rate_limited",
				Message:           "GitHub API rate limit exceeded. Try again later.",
				RetryAfterSeconds: &secs,
			}, nil
		}
		return nil, syncErr
	}

	return GetKingdom200JSONResponse(mapWorldToAPI(world, syncedAt, nextSyncAt, lang)), nil
}

func (s *Server) SyncKingdom(ctx context.Context, req SyncKingdomRequestObject) (SyncKingdomResponseObject, error) {
	username := strings.TrimSpace(req.Username)
	includePrivate := false
	hidePrivateNames := true
	lang := "es"
	if req.Body != nil {
		if req.Body.IncludePrivate != nil {
			includePrivate = *req.Body.IncludePrivate
		}
		if req.Body.HidePrivateNames != nil {
			hidePrivateNames = *req.Body.HidePrivateNames
		}
		lang = langOrDefault(req.Body.Lang)
	}

	// Enforce cooldown if kingdom was synced very recently
	if row, err := s.store.Queries.GetKingdomByUsername(ctx, username); err == nil {
		if nextAt, pErr := time.Parse(time.RFC3339Nano, row.NextSyncAvailableAt); pErr == nil && time.Now().UTC().Before(nextAt) {
			secs := int(time.Until(nextAt).Seconds()) + 1
			return SyncKingdom429JSONResponse{
				Code:              "sync_cooldown",
				Message:           "Kingdom was synced recently. Please wait before syncing again.",
				RetryAfterSeconds: &secs,
			}, nil
		}
	}

	world, syncedAt, nextSyncAt, syncErr := s.performSync(ctx, username, includePrivate, hidePrivateNames, 0)
	if syncErr != nil {
		if errors.Is(syncErr, github.ErrNotFound) {
			return SyncKingdom404JSONResponse{
				Code:    "user_not_found",
				Message: fmt.Sprintf("GitHub user %q was not found.", username),
			}, nil
		}
		var rlErr *github.RateLimitError
		if errors.As(syncErr, &rlErr) {
			secs := int(rlErr.RetryAfter.Seconds())
			return SyncKingdom429JSONResponse{
				Code:              "github_rate_limited",
				Message:           "GitHub API rate limit exceeded.",
				RetryAfterSeconds: &secs,
			}, nil
		}
		return nil, syncErr
	}

	return SyncKingdom200JSONResponse(mapWorldToAPI(world, syncedAt, nextSyncAt, lang)), nil
}

func (s *Server) GetKingdomChronicle(ctx context.Context, req GetKingdomChronicleRequestObject) (GetKingdomChronicleResponseObject, error) {
	username := strings.TrimSpace(req.Username)
	lang := langOrDefault(req.Params.Lang)
	limit := int64(50)
	if req.Params.Limit != nil && *req.Params.Limit > 0 {
		limit = int64(*req.Params.Limit)
	}

	row, err := s.store.Queries.GetKingdomByUsername(ctx, username)
	if errors.Is(err, sql.ErrNoRows) {
		return GetKingdomChronicle404JSONResponse{
			Code:    "kingdom_not_found",
			Message: "Kingdom has not been discovered yet.",
		}, nil
	}
	if err != nil {
		return nil, err
	}

	dbEvents, err := s.store.Queries.ListChronicleEvents(ctx, db.ListChronicleEventsParams{
		KingdomID: row.ID,
		Limit:     limit,
	})
	if err != nil {
		return nil, err
	}

	events := make([]ChronicleEvent, 0, len(dbEvents))
	for _, ev := range dbEvents {
		var params map[string]any
		_ = json.Unmarshal([]byte(ev.ParamsJson), &params)
		occ, _ := time.Parse(time.RFC3339Nano, ev.OccurredAt)
		item := ChronicleEvent{
			Id:         ev.ID,
			Tkey:       ev.Tkey,
			Priority:   int(ev.Priority),
			OccurredAt: occ,
			Text:       sim.RenderEventText(ev.Tkey, params, lang),
			Params:     &params,
		}
		if ev.SettlementID != "" {
			sid := ev.SettlementID
			x, y := int(ev.X), int(ev.Y)
			item.SettlementId = &sid
			item.X = &x
			item.Y = &y
		}
		events = append(events, item)
	}

	return GetKingdomChronicle200JSONResponse{
		Username: row.Username,
		Lang:     Language(lang),
		Events:   events,
	}, nil
}

func (s *Server) ListKingdomSnapshots(ctx context.Context, req ListKingdomSnapshotsRequestObject) (ListKingdomSnapshotsResponseObject, error) {
	username := strings.TrimSpace(req.Username)
	limit := int64(30)
	if req.Params.Limit != nil && *req.Params.Limit > 0 {
		limit = int64(*req.Params.Limit)
	}

	row, err := s.store.Queries.GetKingdomByUsername(ctx, username)
	if errors.Is(err, sql.ErrNoRows) {
		return ListKingdomSnapshots404JSONResponse{
			Code:    "kingdom_not_found",
			Message: "Kingdom has not been discovered yet.",
		}, nil
	}
	if err != nil {
		return nil, err
	}

	rows, err := s.store.Queries.ListKingdomSnapshots(ctx, db.ListKingdomSnapshotsParams{
		KingdomID: row.ID,
		Limit:     limit,
	})
	if err != nil {
		return nil, err
	}

	out := make([]SnapshotSummary, 0, len(rows))
	for _, r := range rows {
		syncedAt, _ := time.Parse(time.RFC3339Nano, r.SyncedAt)
		out = append(out, SnapshotSummary{
			Id:          r.ID,
			Era:         int(r.Era),
			SyncedAt:    syncedAt,
			TotalRepos:  int(r.TotalRepos),
			TotalStars:  int(r.TotalStars),
			ActiveRepos: int(r.ActiveRepos),
			Weather:     r.Weather,
		})
	}

	return ListKingdomSnapshots200JSONResponse{
		Username:  row.Username,
		Snapshots: out,
	}, nil
}

func (s *Server) performSync(ctx context.Context, username string, includePrivate, hidePrivateNames bool, targetYear int) (sim.WorldState, time.Time, time.Time, error) {
	var token string
	var userID sql.NullInt64

	if sess, ok := s.currentSession(ctx); ok && strings.EqualFold(sess.Login, username) {
		userID = sql.NullInt64{Int64: sess.ID, Valid: true}
		if plain, err := crypto.Decrypt(s.cfg.TokenEncKey, sess.AccessTokenEnc); err == nil {
			token = string(plain)
		}
		if sess.IncludePrivate != 0 {
			includePrivate = true
		}
	}

	snap, err := s.gh.FetchUserSnapshot(ctx, username, token, includePrivate)
	if err != nil {
		return sim.WorldState{}, time.Time{}, time.Time{}, err
	}

	now := time.Now().UTC()
	nextSyncAt := now.Add(s.cfg.SyncCooldown)

	// Always compute & persist the present-day world + raw GitHub snapshot
	presentWorld := sim.Simulate(sim.SimulationInput{
		Snapshot:         *snap,
		HidePrivateNames: hidePrivateNames,
		Now:              now,
	})

	stateBytes, err := json.Marshal(presentWorld)
	if err != nil {
		return sim.WorldState{}, time.Time{}, time.Time{}, err
	}
	rawSnapBytes, _ := json.Marshal(snap)

	privacyInt := int64(0)
	if hidePrivateNames {
		privacyInt = 1
	}

	if _, err := s.store.Queries.UpsertKingdom(ctx, db.UpsertKingdomParams{
		ID:                  presentWorld.ID,
		Username:            presentWorld.Username,
		UserID:              userID,
		RealmName:           presentWorld.RealmName,
		Motto:               presentWorld.Motto,
		AvatarUrl:           presentWorld.AvatarURL,
		Seed:                presentWorld.Seed,
		Era:                 int64(presentWorld.Era),
		PrivacyMode:         privacyInt,
		LastSyncedAt:        now.Format(time.RFC3339Nano),
		NextSyncAvailableAt: nextSyncAt.Format(time.RFC3339Nano),
		LatestStateJson:     string(stateBytes),
		RawSnapshotJson:     string(rawSnapBytes),
	}); err != nil {
		return sim.WorldState{}, time.Time{}, time.Time{}, err
	}

	_, _ = s.store.Queries.InsertKingdomSnapshot(ctx, db.InsertKingdomSnapshotParams{
		KingdomID:   presentWorld.ID,
		Era:         int64(presentWorld.Era),
		SyncedAt:    now.Format(time.RFC3339Nano),
		TotalRepos:  int64(presentWorld.Stats.TotalRepos),
		ActiveRepos: int64(presentWorld.Stats.ActiveRepos),
		TotalStars:  int64(presentWorld.Stats.TotalStars),
		Weather:     presentWorld.Weather.Condition,
		StateJson:   string(stateBytes),
	})

	for _, ev := range presentWorld.RecentEvents {
		pJSON, _ := json.Marshal(ev.Params)
		_ = s.store.Queries.InsertChronicleEvent(ctx, db.InsertChronicleEventParams{
			ID:           ev.ID,
			KingdomID:    presentWorld.ID,
			Tkey:         ev.TKey,
			Priority:     int64(ev.Priority),
			OccurredAt:   ev.OccurredAt.Format(time.RFC3339Nano),
			SettlementID: ev.SettlementID,
			X:            int64(ev.X),
			Y:            int64(ev.Y),
			ParamsJson:   string(pJSON),
		})
	}

	if targetYear > 0 && targetYear < presentWorld.CurrentYear {
		histWorld := sim.Simulate(sim.SimulationInput{
			Snapshot:         *snap,
			HidePrivateNames: hidePrivateNames,
			TargetYear:       targetYear,
			Now:              now,
		})
		return histWorld, now, nextSyncAt, nil
	}

	return presentWorld, now, nextSyncAt, nil
}

func (s *Server) currentSession(ctx context.Context) (db.GetSessionWithUserRow, bool) {
	r := requestFromCtx(ctx)
	if r == nil {
		return db.GetSessionWithUserRow{}, false
	}
	c, err := r.Cookie(sessionCookieName)
	if err != nil || c.Value == "" {
		return db.GetSessionWithUserRow{}, false
	}
	row, err := s.store.Queries.GetSessionWithUser(ctx, c.Value)
	if err != nil {
		return db.GetSessionWithUserRow{}, false
	}
	exp, err := time.Parse(time.RFC3339Nano, row.SessionExpiresAt)
	if err != nil || time.Now().UTC().After(exp) {
		_ = s.store.Queries.DeleteSession(ctx, c.Value)
		return db.GetSessionWithUserRow{}, false
	}
	return row, true
}

func langOrDefault(l *Language) string {
	if l != nil && *l == En {
		return "en"
	}
	return "es"
}

func mapWorldToAPI(w sim.WorldState, syncedAt, nextSyncAt time.Time, lang string) KingdomResponse {
	regions := make([]Region, 0, len(w.Island.Regions))
	for _, r := range w.Island.Regions {
		regions = append(regions, Region{
			Id:      r.ID,
			Name:    r.Name,
			CenterX: r.CenterX,
			CenterY: r.CenterY,
			Biome:   RegionBiome(r.Biome),
		})
	}

	settlements := make([]Settlement, 0, len(w.Settlements))
	for _, s := range w.Settlements {
		blds := make([]Building, 0, len(s.Buildings))
		for _, b := range s.Buildings {
			blds = append(blds, Building{
				Kind:  BuildingKind(b.Kind),
				X:     b.X,
				Y:     b.Y,
				Level: b.Level,
			})
		}
		item := Settlement{
			Id:           s.ID,
			DisplayName:  s.DisplayName,
			LoreName:     s.LoreName,
			Kind:         SettlementKind(s.Kind),
			Architecture: SettlementArchitecture(s.Architecture),
			Language:     s.Language,
			Tier:         s.Tier,
			X:            s.X,
			Y:            s.Y,
			Radius:       s.Radius,
			Population:   s.Population,
			Stars:        s.Stars,
			Forks:        s.Forks,
			OpenIssues:   s.OpenIssues,
			Archived:     s.Archived,
			IsPrivate:    s.IsPrivate,
			LastPushedAt: s.LastPushedAt,
			Buildings:    blds,
		}
		if s.RepoName != "" {
			rn := s.RepoName
			item.RepoName = &rn
		}
		settlements = append(settlements, item)
	}

	roads := make([]Road, 0, len(w.Roads))
	for _, rd := range w.Roads {
		pts := make([]GridPoint, 0, len(rd.Points))
		for _, p := range rd.Points {
			pts = append(pts, GridPoint{X: p.X, Y: p.Y})
		}
		roads = append(roads, Road{
			FromSettlementId: rd.FromSettlementID,
			ToSettlementId:   rd.ToSettlementID,
			Points:           pts,
		})
	}

	wars := make([]WarCampaign, 0, len(w.Wars))
	for _, wc := range w.Wars {
		pts := make([]GridPoint, 0, len(wc.Path))
		for _, p := range wc.Path {
			pts = append(pts, GridPoint{X: p.X, Y: p.Y})
		}
		wars = append(wars, WarCampaign{
			Id:               wc.ID,
			Name:             wc.Name,
			Cause:            WarCampaignCause(wc.Cause),
			Phase:            WarCampaignPhase(wc.Phase),
			AttackerId:       wc.AttackerID,
			DefenderId:       wc.DefenderID,
			AttackerName:     wc.AttackerName,
			DefenderName:     wc.DefenderName,
			AttackerStrength: wc.AttackerStrength,
			DefenderStrength: wc.DefenderStrength,
			DurationDays:     wc.DurationDays,
			Path:             pts,
		})
	}

	events := make([]ChronicleEvent, 0, len(w.RecentEvents))
	for _, ev := range w.RecentEvents {
		params := ev.Params
		item := ChronicleEvent{
			Id:         ev.ID,
			Tkey:       ev.TKey,
			Priority:   ev.Priority,
			OccurredAt: ev.OccurredAt,
			Text:       sim.RenderEventText(ev.TKey, ev.Params, lang),
			Params:     &params,
		}
		if ev.SettlementID != "" {
			sid := ev.SettlementID
			x, y := ev.X, ev.Y
			item.SettlementId = &sid
			item.X = &x
			item.Y = &y
		}
		events = append(events, item)
	}

	motto := w.Motto
	avatar := w.AvatarURL
	privacy := w.PrivacyMode
	weather := WeatherState{
		Condition: WeatherStateCondition(w.Weather.Condition),
		Intensity: w.Weather.Intensity,
		TimeOfDay: w.Weather.TimeOfDay,
	}
	if w.Weather.Cause != "" {
		cause := w.Weather.Cause
		weather.Cause = &cause
	}

	timeline := make([]TimelineYear, 0, len(w.Timeline))
	for _, ty := range w.Timeline {
		timeline = append(timeline, TimelineYear{
			Year:       ty.Year,
			Era:        ty.Era,
			TotalRepos: ty.TotalRepos,
			NewRepos:   ty.NewRepos,
		})
	}

	return KingdomResponse{
		Id:                  w.ID,
		Username:            w.Username,
		RealmName:           w.RealmName,
		Motto:               &motto,
		AvatarUrl:           &avatar,
		Seed:                w.Seed,
		Era:                 w.Era,
		FoundedYear:         w.FoundedYear,
		CurrentYear:         w.CurrentYear,
		ViewingYear:         w.ViewingYear,
		Timeline:            timeline,
		SyncedAt:            syncedAt,
		NextSyncAvailableAt: nextSyncAt,
		PrivacyMode:         &privacy,
		Weather:             weather,
		Resources: KingdomResources{
			Gold:    w.Resources.Gold,
			Stone:   w.Resources.Stone,
			Mana:    w.Resources.Mana,
			Defense: w.Resources.Defense,
		},
		Stats: KingdomStats{
			TotalRepos:       w.Stats.TotalRepos,
			ActiveRepos:      w.Stats.ActiveRepos,
			ArchivedRepos:    w.Stats.ArchivedRepos,
			TotalStars:       w.Stats.TotalStars,
			TotalForks:       w.Stats.TotalForks,
			OpenIssues:       w.Stats.OpenIssues,
			RecentCommits:    w.Stats.RecentCommits,
			OpenPrs:          w.Stats.OpenPRs,
			MergedPrs:        w.Stats.MergedPRs,
			DominantLanguage: w.Stats.DominantLanguage,
		},
		Island: IslandGrid{
			Width:   w.Island.Width,
			Height:  w.Island.Height,
			Regions: regions,
			Tiles:   w.Island.Tiles,
		},
		Settlements:  settlements,
		Roads:        roads,
		Wars:         wars,
		RecentEvents: events,
	}
}
