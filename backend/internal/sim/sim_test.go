package sim

import (
	"testing"
	"time"

	"github.com/git-kingdoms/backend/internal/github"
)

func TestSimulateDeterministic(t *testing.T) {
	now := time.Date(2026, 12, 3, 15, 0, 0, 0, time.UTC)
	snap := github.SnapshotData{
		Profile: github.UserProfile{
			ID:        42,
			Login:     "octocat",
			AvatarURL: "https://example.com/a.png",
		},
		Repos: []github.Repository{
			{ID: 1, Name: "kingdom-core", Language: "Go", StargazersCount: 120, ForksCount: 15, PushedAt: now.AddDate(0, 0, -2)},
			{ID: 2, Name: "secret-forge", Private: true, Language: "Rust", StargazersCount: 5, PushedAt: now.AddDate(0, 0, -5)},
			{ID: 3, Name: "old-scrolls", Archived: true, Language: "Python", PushedAt: now.AddDate(-2, 0, 0)},
		},
		Activity: github.ActivitySummary{
			RecentCommits: 22,
			MergedPRs:     4,
		},
	}

	w1 := Simulate(SimulationInput{Snapshot: snap, HidePrivateNames: true, Now: now})
	w2 := Simulate(SimulationInput{Snapshot: snap, HidePrivateNames: true, Now: now})

	if w1.Seed != w2.Seed || w1.RealmName != w2.RealmName {
		t.Fatalf("expected deterministic realm, got (%d,%s) vs (%d,%s)", w1.Seed, w1.RealmName, w2.Seed, w2.RealmName)
	}
	if len(w1.Settlements) != 3 {
		t.Fatalf("expected 3 settlements, got %d", len(w1.Settlements))
	}
	if w1.Settlements[0].Kind != "capital" {
		t.Fatalf("expected top repo to be capital, got %s", w1.Settlements[0].Kind)
	}
	if w1.Settlements[1].RepoName != "" || w1.Settlements[1].DisplayName != w1.Settlements[1].LoreName {
		t.Fatalf("expected private repo name to be hidden, got repo=%q display=%q", w1.Settlements[1].RepoName, w1.Settlements[1].DisplayName)
	}
	if w1.Settlements[2].Kind != "ruins" {
		t.Fatalf("expected archived repo to be ruins, got %s", w1.Settlements[2].Kind)
	}
	if len(w1.Roads) != 2 {
		t.Fatalf("expected MST of 2 roads for 3 settlements, got %d", len(w1.Roads))
	}
	if w1.Weather.Condition != "golden" {
		t.Fatalf("expected golden weather for active streak, got %s", w1.Weather.Condition)
	}
}
