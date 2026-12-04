package sim

import (
	"fmt"
	"hash/fnv"
	"math"
	"math/rand"
	"strings"
	"time"

	"github.com/git-kingdoms/backend/internal/github"
)

// Terrain tile codes for the island grid.
const (
	TileDeepWater = 0
	TileWater     = 1
	TileSand      = 2
	TilePlains    = 3
	TileForest    = 4
	TileHills     = 5
	TileMountain  = 6
	TileVolcanic  = 7
)

const (
	GridWidth  = 128
	GridHeight = 128
)

type SimulationInput struct {
	Snapshot         github.SnapshotData
	HidePrivateNames bool
	PreviousEra      int
	TargetYear       int
	Now              time.Time
}

type TimelineYear struct {
	Year       int `json:"year"`
	Era        int `json:"era"`
	TotalRepos int `json:"totalRepos"`
	NewRepos   int `json:"newRepos"`
}

type WorldState struct {
	ID           string           `json:"id"`
	Username     string           `json:"username"`
	RealmName    string           `json:"realmName"`
	Motto        string           `json:"motto"`
	AvatarURL    string           `json:"avatarUrl"`
	Seed         int64            `json:"seed"`
	Era          int              `json:"era"`
	FoundedYear  int              `json:"foundedYear"`
	CurrentYear  int              `json:"currentYear"`
	ViewingYear  int              `json:"viewingYear"`
	Timeline     []TimelineYear   `json:"timeline"`
	PrivacyMode  bool             `json:"privacyMode"`
	Weather      WeatherState     `json:"weather"`
	Resources    KingdomResources `json:"resources"`
	Stats        KingdomStats     `json:"stats"`
	Island       IslandGrid       `json:"island"`
	Settlements  []Settlement     `json:"settlements"`
	Roads        []Road           `json:"roads"`
	Wars         []WarCampaign    `json:"wars"`
	RecentEvents []ChronicleEvent `json:"recentEvents"`
}

type WeatherState struct {
	Condition string  `json:"condition"`
	Intensity float32 `json:"intensity"`
	TimeOfDay float32 `json:"timeOfDay"`
	Cause     string  `json:"cause,omitempty"`
}

type KingdomResources struct {
	Gold    int `json:"gold"`
	Stone   int `json:"stone"`
	Mana    int `json:"mana"`
	Defense int `json:"defense"`
}

type KingdomStats struct {
	TotalRepos       int    `json:"totalRepos"`
	ActiveRepos      int    `json:"activeRepos"`
	ArchivedRepos    int    `json:"archivedRepos"`
	TotalStars       int    `json:"totalStars"`
	TotalForks       int    `json:"totalForks"`
	OpenIssues       int    `json:"openIssues"`
	RecentCommits    int    `json:"recentCommits"`
	OpenPRs          int    `json:"openPrs"`
	MergedPRs        int    `json:"mergedPrs"`
	DominantLanguage string `json:"dominantLanguage"`
}

type IslandGrid struct {
	Width   int      `json:"width"`
	Height  int      `json:"height"`
	Regions []Region `json:"regions"`
	Tiles   []int    `json:"tiles"`
}

type Region struct {
	ID      int    `json:"id"`
	Name    string `json:"name"`
	CenterX int    `json:"centerX"`
	CenterY int    `json:"centerY"`
	Biome   string `json:"biome"`
}

type Settlement struct {
	ID           string     `json:"id"`
	RepoName     string     `json:"repoName,omitempty"`
	DisplayName  string     `json:"displayName"`
	LoreName     string     `json:"loreName"`
	Kind         string     `json:"kind"`
	Architecture string     `json:"architecture"`
	Language     string     `json:"language"`
	Tier         int        `json:"tier"`
	X            int        `json:"x"`
	Y            int        `json:"y"`
	Radius       int        `json:"radius"`
	Population   int        `json:"population"`
	Stars        int        `json:"stars"`
	Forks        int        `json:"forks"`
	OpenIssues   int        `json:"openIssues"`
	Archived     bool       `json:"archived"`
	IsPrivate    bool       `json:"isPrivate"`
	LastPushedAt *time.Time `json:"lastPushedAt,omitempty"`
	Buildings    []Building `json:"buildings"`
}

type Building struct {
	Kind  string `json:"kind"`
	X     int    `json:"x"`
	Y     int    `json:"y"`
	Level int    `json:"level"`
}

type Road struct {
	FromSettlementID string      `json:"fromSettlementId"`
	ToSettlementID   string      `json:"toSettlementId"`
	Points           []GridPoint `json:"points"`
}

type GridPoint struct {
	X int `json:"x"`
	Y int `json:"y"`
}

type WarCampaign struct {
	ID               string      `json:"id"`
	Name             string      `json:"name"`
	Cause            string      `json:"cause"`
	Phase            string      `json:"phase"`
	AttackerID       string      `json:"attackerId"`
	DefenderID       string      `json:"defenderId"`
	AttackerName     string      `json:"attackerName"`
	DefenderName     string      `json:"defenderName"`
	AttackerStrength int         `json:"attackerStrength"`
	DefenderStrength int         `json:"defenderStrength"`
	DurationDays     int         `json:"durationDays"`
	Path             []GridPoint `json:"path"`
}

type ChronicleEvent struct {
	ID           string         `json:"id"`
	TKey         string         `json:"tkey"`
	Priority     int            `json:"priority"`
	OccurredAt   time.Time      `json:"occurredAt"`
	SettlementID string         `json:"settlementId,omitempty"`
	X            int            `json:"x,omitempty"`
	Y            int            `json:"y,omitempty"`
	Params       map[string]any `json:"params,omitempty"`
}

// Simulate deterministically builds a living island kingdom from a GitHub snapshot.
func Simulate(in SimulationInput) WorldState {
	now := in.Now
	if now.IsZero() {
		now = time.Now().UTC()
	}

	login := strings.ToLower(strings.TrimSpace(in.Snapshot.Profile.Login))
	seed := hashSeed("kingdom:" + login)
	rng := rand.New(rand.NewSource(seed))

	currentYear := now.Year()
	foundedYear := currentYear
	if !in.Snapshot.Profile.CreatedAt.IsZero() && in.Snapshot.Profile.CreatedAt.Year() < foundedYear {
		foundedYear = in.Snapshot.Profile.CreatedAt.Year()
	}
	for _, r := range in.Snapshot.Repos {
		if !r.CreatedAt.IsZero() && r.CreatedAt.Year() < foundedYear {
			foundedYear = r.CreatedAt.Year()
		}
	}

	viewingYear := in.TargetYear
	if viewingYear < foundedYear || viewingYear > currentYear {
		viewingYear = currentYear
	}

	era := viewingYear - foundedYear + 1
	if era < 1 {
		era = 1
	}

	timeline := buildTimeline(foundedYear, currentYear, in.Snapshot.Repos)
	island := generateIsland(seed, rng)

	// Precompute stable coordinates for ALL repos so cities never jump when scrubbing through time!
	allCoords := assignSettlementCoords(seed, island, in.Snapshot.Repos)

	// Build historical view of the snapshot as of viewingYear
	asOf := now
	snapView := in.Snapshot
	newInYear := 0
	if viewingYear < currentYear {
		asOf = time.Date(viewingYear, 12, 31, 23, 59, 59, 0, time.UTC)
		snapView, newInYear = projectSnapshotToYear(in.Snapshot, viewingYear, asOf, now)
	} else {
		for _, r := range in.Snapshot.Repos {
			if !r.CreatedAt.IsZero() && r.CreatedAt.Year() == currentYear {
				newInYear++
			}
		}
	}

	stats := computeStats(snapView, asOf)
	weather := computeWeather(stats, asOf)
	resources := computeResources(stats)
	settlements := placeSettlements(seed, island, snapView.Repos, allCoords, in.HidePrivateNames, asOf)
	roads := buildRoads(island, settlements)
	wars := buildWars(seed, stats, settlements, roads)
	events := generateEvents(login, era, viewingYear, currentYear, newInYear, stats, weather, settlements, wars, asOf)

	return WorldState{
		ID:           fmt.Sprintf("k-%x", uint64(seed)),
		Username:     in.Snapshot.Profile.Login,
		RealmName:    generateRealmName(seed),
		Motto:        generateMotto(seed, stats.DominantLanguage),
		AvatarURL:    in.Snapshot.Profile.AvatarURL,
		Seed:         seed,
		Era:          era,
		FoundedYear:  foundedYear,
		CurrentYear:  currentYear,
		ViewingYear:  viewingYear,
		Timeline:     timeline,
		PrivacyMode:  in.HidePrivateNames,
		Weather:      weather,
		Resources:    resources,
		Stats:        stats,
		Island:       island,
		Settlements:  settlements,
		Roads:        roads,
		Wars:         wars,
		RecentEvents: events,
	}
}

func hashSeed(s string) int64 {
	h := fnv.New64a()
	_, _ = h.Write([]byte(s))
	return int64(h.Sum64() & 0x7fffffffffffffff)
}

// Deterministic 2D value noise + FBM for rich organic coastlines, bays, and mountain ridges.
func hash2D(ix, iy int, seed int64) float64 {
	n := uint64(ix)*374761393 + uint64(iy)*668265263 + uint64(seed)*1442695041
	n = (n ^ (n >> 13)) * 1274126177
	n = n ^ (n >> 16)
	return float64(n&0xffff) / 65535.0
}

func valueNoise2D(x, y float64, seed int64) float64 {
	ix := int(math.Floor(x))
	iy := int(math.Floor(y))
	fx := x - float64(ix)
	fy := y - float64(iy)
	// Smoothstep
	u := fx * fx * (3.0 - 2.0*fx)
	v := fy * fy * (3.0 - 2.0*fy)

	a := hash2D(ix, iy, seed)
	b := hash2D(ix+1, iy, seed)
	c := hash2D(ix, iy+1, seed)
	d := hash2D(ix+1, iy+1, seed)

	return a + (b-a)*u + (c-a)*v + (a-b-c+d)*u*v
}

func fbm2D(x, y float64, seed int64, octaves int) float64 {
	sum := 0.0
	amp := 0.5
	freq := 1.0
	norm := 0.0
	for i := 0; i < octaves; i++ {
		sum += amp * valueNoise2D(x*freq, y*freq, seed+int64(i*1013))
		norm += amp
		amp *= 0.5
		freq *= 2.05
	}
	return sum / norm
}

func generateIsland(seed int64, rng *rand.Rand) IslandGrid {
	tiles := make([]int, GridWidth*GridHeight)
	cx := float64(GridWidth) / 2.0
	cy := float64(GridHeight) / 2.0
	rx := float64(GridWidth) * 0.44
	ry := float64(GridHeight) * 0.41

	ox := rng.Float64() * 100.0
	oy := rng.Float64() * 100.0

	for y := 0; y < GridHeight; y++ {
		for x := 0; x < GridWidth; x++ {
			nx := (float64(x) - cx) / rx
			ny := (float64(y) - cy) / ry
			// Slightly warped distance for natural bays & peninsulas
			warp := (fbm2D(float64(x)*0.035+ox, float64(y)*0.035+oy, seed+7, 3) - 0.5) * 0.36
			dist := math.Sqrt(nx*nx+ny*ny) + warp

			detail := fbm2D(float64(x)*0.055+ox, float64(y)*0.055+oy, seed+31, 4)
			moisture := fbm2D(float64(x)*0.065+oy, float64(y)*0.065+ox, seed+97, 3)

			elev := (1.0 - dist*0.92) + (detail-0.48)*0.55

			tile := TileDeepWater
			switch {
			case elev < 0.06:
				tile = TileDeepWater
			case elev < 0.16:
				tile = TileWater
			case elev < 0.23:
				tile = TileSand
			case elev < 0.55:
				if moisture > 0.52 {
					tile = TileForest
				} else {
					tile = TilePlains
				}
			case elev < 0.72:
				tile = TileHills
			case elev < 0.86:
				tile = TileMountain
			default:
				tile = TileVolcanic
			}

			tiles[y*GridWidth+x] = tile
		}
	}

	biomes := []string{"plains", "forest", "highlands", "coast", "volcanic", "arcane"}
	centers := [][2]int{
		{GridWidth / 4, GridHeight / 4},
		{GridWidth * 3 / 4, GridHeight / 4},
		{GridWidth / 2, GridHeight / 2},
		{GridWidth / 4, GridHeight * 3 / 4},
		{GridWidth * 3 / 4, GridHeight * 3 / 4},
	}

	regions := make([]Region, 0, len(centers))
	for i, c := range centers {
		rSeed := hashSeed(fmt.Sprintf("%d:region:%d", seed, i))
		regions = append(regions, Region{
			ID:      i + 1,
			Name:    generateRegionName(rSeed),
			CenterX: c[0],
			CenterY: c[1],
			Biome:   biomes[int(rSeed%int64(len(biomes)))],
		})
	}

	return IslandGrid{
		Width:   GridWidth,
		Height:  GridHeight,
		Regions: regions,
		Tiles:   tiles,
	}
}

func computeStats(snap github.SnapshotData, now time.Time) KingdomStats {
	langCounts := map[string]int{}
	stats := KingdomStats{
		TotalRepos:    len(snap.Repos),
		RecentCommits: snap.Activity.RecentCommits,
		OpenPRs:       snap.Activity.OpenPRs,
		MergedPRs:     snap.Activity.MergedPRs,
	}

	cutoff := now.AddDate(0, 0, -90)
	for _, r := range snap.Repos {
		stats.TotalStars += r.StargazersCount
		stats.TotalForks += r.ForksCount
		stats.OpenIssues += r.OpenIssuesCount
		if r.Archived {
			stats.ArchivedRepos++
		} else if r.PushedAt.After(cutoff) {
			stats.ActiveRepos++
		}
		if r.Language != "" {
			langCounts[r.Language]++
		}
	}

	bestLang := "Unknown"
	bestCount := 0
	for lang, cnt := range langCounts {
		if cnt > bestCount || (cnt == bestCount && lang < bestLang) {
			bestLang = lang
			bestCount = cnt
		}
	}
	stats.DominantLanguage = bestLang
	return stats
}

func computeWeather(stats KingdomStats, now time.Time) WeatherState {
	hourFrac := float32(now.Hour()*60+now.Minute()) / 1440.0
	switch {
	case stats.OpenIssues >= 40:
		return WeatherState{Condition: "wildfire", Intensity: 0.8, TimeOfDay: hourFrac, Cause: "open_issues"}
	case stats.RecentCommits >= 40:
		return WeatherState{Condition: "storm", Intensity: 0.75, TimeOfDay: hourFrac, Cause: "commit_surge"}
	case stats.RecentCommits >= 15 || stats.MergedPRs >= 3:
		return WeatherState{Condition: "golden", Intensity: 0.7, TimeOfDay: hourFrac, Cause: "active_streak"}
	case stats.ActiveRepos == 0 && stats.TotalRepos > 0:
		return WeatherState{Condition: "fog", Intensity: 0.65, TimeOfDay: hourFrac, Cause: "dormant_realm"}
	case stats.OpenPRs >= 5:
		return WeatherState{Condition: "rain", Intensity: 0.5, TimeOfDay: hourFrac, Cause: "pending_prs"}
	default:
		return WeatherState{Condition: "clear", Intensity: 0.25, TimeOfDay: hourFrac}
	}
}

func computeResources(stats KingdomStats) KingdomResources {
	return KingdomResources{
		Gold:    stats.TotalStars*10 + stats.TotalForks*25 + stats.MergedPRs*40,
		Stone:   stats.TotalRepos*15 + stats.ActiveRepos*30,
		Mana:    stats.RecentCommits*12 + stats.ActiveRepos*10,
		Defense: max(10, stats.ActiveRepos*20-stats.OpenIssues*2),
	}
}

func buildTimeline(foundedYear, currentYear int, repos []github.Repository) []TimelineYear {
	var out []TimelineYear
	for y := foundedYear; y <= currentYear; y++ {
		total := 0
		created := 0
		for _, r := range repos {
			ry := currentYear
			if !r.CreatedAt.IsZero() {
				ry = r.CreatedAt.Year()
			}
			if ry <= y {
				total++
			}
			if ry == y {
				created++
			}
		}
		out = append(out, TimelineYear{
			Year:       y,
			Era:        y - foundedYear + 1,
			TotalRepos: total,
			NewRepos:   created,
		})
	}
	return out
}

// projectSnapshotToYear reconstructs what the user's GitHub kingdom looked like at the end of targetYear.
func projectSnapshotToYear(full github.SnapshotData, targetYear int, asOf, now time.Time) (github.SnapshotData, int) {
	var filtered []github.Repository
	newInYear := 0

	for _, r := range full.Repos {
		createdYear := now.Year()
		if !r.CreatedAt.IsZero() {
			createdYear = r.CreatedAt.Year()
		}
		if createdYear > targetYear {
			continue
		}
		if createdYear == targetYear {
			newInYear++
		}

		// Compute smooth growth fraction from repo creation to present
		totalSpan := now.Sub(r.CreatedAt).Hours()
		elapsed := asOf.Sub(r.CreatedAt).Hours()
		frac := 1.0
		if totalSpan > 24 && elapsed >= 0 {
			frac = math.Min(1.0, math.Max(0.06, elapsed/totalSpan))
		}
		growth := math.Pow(frac, 1.35)

		proj := r
		proj.StargazersCount = int(math.Round(float64(r.StargazersCount) * growth))
		proj.ForksCount = int(math.Round(float64(r.ForksCount) * growth))
		proj.OpenIssuesCount = int(math.Round(float64(r.OpenIssuesCount) * growth))
		proj.Size = max(50, int(math.Round(float64(r.Size)*math.Sqrt(frac))))
		if r.PushedAt.After(asOf) {
			proj.PushedAt = asOf
			proj.Archived = false
		}
		filtered = append(filtered, proj)
	}

	return github.SnapshotData{
		Profile: full.Profile,
		Repos:   filtered,
		Activity: github.ActivitySummary{
			RecentCommits: newInYear*14 + len(filtered)*2,
			MergedPRs:     max(0, newInYear),
		},
	}, newInYear
}

type gridCoord struct{ x, y int }

func assignSettlementCoords(seed int64, island IslandGrid, repos []github.Repository) map[int64]gridCoord {
	const maxSettlements = 28
	limit := len(repos)
	if limit > maxSettlements {
		limit = maxSettlements
	}

	var land []gridCoord
	isSafeSettlementCenter := func(cx, cy int) bool {
		t := island.Tiles[cy*island.Width+cx]
		if t != TilePlains && t != TileForest {
			return false
		}
		for dy := -3; dy <= 3; dy++ {
			for dx := -3; dx <= 3; dx++ {
				nt := island.Tiles[(cy+dy)*island.Width+(cx+dx)]
				if nt >= TileMountain || nt == TileDeepWater {
					return false
				}
			}
		}
		return true
	}

	for y := 10; y < island.Height-10; y++ {
		for x := 10; x < island.Width-10; x++ {
			if isSafeSettlementCenter(x, y) {
				land = append(land, gridCoord{x, y})
			}
		}
	}
	if len(land) == 0 {
		for y := 10; y < island.Height-10; y++ {
			for x := 10; x < island.Width-10; x++ {
				t := island.Tiles[y*island.Width+x]
				if t >= TileSand && t <= TileHills {
					land = append(land, gridCoord{x, y})
				}
			}
		}
	}
	if len(land) == 0 {
		land = append(land, gridCoord{island.Width / 2, island.Height / 2})
	}

	coords := make(map[int64]gridCoord, limit)
	var placed []gridCoord
	for i := 0; i < limit; i++ {
		r := repos[i]
		rSeed := hashSeed(fmt.Sprintf("%d:repo:%d:%s", seed, r.ID, r.Name))
		chosen := land[int(rSeed%int64(len(land)))]
		bestDist := -1.0
		for attempt := 0; attempt < 40; attempt++ {
			cand := land[int((rSeed+int64(attempt*97))%int64(len(land)))]
			minD := 9999.0
			for _, ex := range placed {
				d := math.Hypot(float64(cand.x-ex.x), float64(cand.y-ex.y))
				if d < minD {
					minD = d
				}
			}
			if len(placed) == 0 || minD > bestDist {
				bestDist = minD
				chosen = cand
			}
		}
		coords[r.ID] = chosen
		placed = append(placed, chosen)
	}
	return coords
}

func placeSettlements(
	seed int64,
	island IslandGrid,
	repos []github.Repository,
	allCoords map[int64]gridCoord,
	hidePrivateNames bool,
	now time.Time,
) []Settlement {
	const maxSettlements = 28
	limit := len(repos)
	if limit > maxSettlements {
		limit = maxSettlements
	}

	settlements := make([]Settlement, 0, limit)
	for i := 0; i < limit; i++ {
		r := repos[i]
		chosen, ok := allCoords[r.ID]
		if !ok {
			chosen = gridCoord{island.Width / 2, island.Height / 2}
		}
		rSeed := hashSeed(fmt.Sprintf("%d:repo:%d:%s", seed, r.ID, r.Name))

		tier := computeTier(r, i == 0)
		kind := classifySettlement(r, i == 0, now)
		arch := languageArchitecture(r.Language)
		loreName := generateSettlementLoreName(rSeed)

		displayName := r.Name
		repoName := r.Name
		if r.Private && hidePrivateNames {
			displayName = loreName
			repoName = ""
		}

		var pushed *time.Time
		if !r.PushedAt.IsZero() {
			t := r.PushedAt
			pushed = &t
		}

		ageYears := 0
		if !r.CreatedAt.IsZero() && now.Year() > r.CreatedAt.Year() {
			ageYears = now.Year() - r.CreatedAt.Year()
		}

		s := Settlement{
			ID:           fmt.Sprintf("s-%x", uint64(rSeed)),
			RepoName:     repoName,
			DisplayName:  displayName,
			LoreName:     loreName,
			Kind:         kind,
			Architecture: arch,
			Language:     fallbackStr(r.Language, "Unknown"),
			Tier:         tier,
			X:            chosen.x,
			Y:            chosen.y,
			Radius:       computeRadius(r, tier),
			Population:   computePopulation(r, tier, ageYears),
			Stars:        r.StargazersCount,
			Forks:        r.ForksCount,
			OpenIssues:   r.OpenIssuesCount,
			Archived:     r.Archived,
			IsPrivate:    r.Private,
			LastPushedAt: pushed,
			Buildings:    zoneBuildings(island, chosen.x, chosen.y, kind, arch, tier, r, ageYears),
		}
		settlements = append(settlements, s)
	}

	return settlements
}

func computeTier(r github.Repository, isTop bool) int {
	if r.Archived {
		return 1
	}
	// True logarithmic magnitude: small personal repos stay Tier 1-2;
	// only genuinely massive repos (1,000+ stars / huge codebase) reach Tier 4.
	mag := float64(r.StargazersCount) + float64(r.ForksCount)*2.0 + float64(r.Size)/800.0
	if isTop && mag >= 10 {
		mag *= 1.25
	}
	switch {
	case mag >= 1000:
		return 4
	case mag >= 80:
		return 3
	case mag >= 12:
		return 2
	default:
		return 1
	}
}

func computeRadius(r github.Repository, tier int) int {
	if r.Archived {
		return 3
	}
	logMag := math.Log10(float64(max(1, r.StargazersCount+r.ForksCount*2+r.Size/400+1)))
	rad := 4 + int(math.Round(logMag*2.2))
	if rad < tier+2 {
		rad = tier + 2
	}
	if rad > 16 {
		rad = 16
	}
	return rad
}

func computePopulation(r github.Repository, tier, ageYears int) int {
	return 15 + ageYears*22 + tier*30 + r.StargazersCount*3 + r.ForksCount*5 + r.Size/100
}

func classifySettlement(r github.Repository, isTop bool, now time.Time) string {
	if r.Archived || (!r.PushedAt.IsZero() && now.Sub(r.PushedAt) > 365*24*time.Hour) {
		return "ruins"
	}
	if isTop {
		return "capital"
	}
	if r.StargazersCount >= 20 || r.ForksCount >= 10 {
		return "city"
	}
	if r.OpenIssuesCount == 0 && r.Size > 2000 {
		return "fortress"
	}
	return "village"
}

func languageArchitecture(lang string) string {
	switch strings.ToLower(strings.TrimSpace(lang)) {
	case "rust", "c", "c++", "zig":
		return "forge"
	case "typescript", "javascript", "html", "css", "vue", "svelte":
		return "merchant"
	case "python", "jupyter notebook", "r", "julia":
		return "academy"
	case "go", "elixir", "erlang":
		return "harbor"
	case "java", "kotlin", "c#", "scala":
		return "citadel"
	case "ruby", "php", "swift", "dart":
		return "grove"
	default:
		return "monolith"
	}
}

func zoneBuildings(island IslandGrid, cx, cy int, kind, arch string, tier int, r github.Repository, ageYears int) []Building {
	isBuildable := func(x, y int) bool {
		if x < 2 || y < 2 || x >= island.Width-2 || y >= island.Height-2 {
			return false
		}
		t := island.Tiles[y*island.Width+x]
		return t >= TileSand && t <= TileHills
	}

	if kind == "ruins" {
		out := []Building{{Kind: "ruin", X: cx, Y: cy, Level: 1}}
		for _, off := range [][2]int{{2, 0}, {-1, 2}} {
			if isBuildable(cx+off[0], cy+off[1]) {
				out = append(out, Building{Kind: "ruin", X: cx + off[0], Y: cy + off[1], Level: 1})
			}
		}
		return out
	}

	// Year 0 (Founding year): starts as a small pioneer outpost (level 1, 1-2 buildings)
	// and visibly grows taller & wider with every passing year!
	centerLevel := min(4, max(1, min(tier, 1+ageYears/2)))
	centerKind := "keep"
	if kind == "capital" && ageYears >= 1 {
		centerKind = "palace"
	}

	buildings := []Building{
		{Kind: centerKind, X: cx, Y: cy, Level: centerLevel},
	}

	emblem := "tower"
	switch arch {
	case "forge":
		emblem = "forge"
	case "merchant":
		emblem = "market"
	case "academy":
		emblem = "academy"
	case "harbor":
		emblem = "harbor"
	case "citadel":
		emblem = "wall"
	}
	if ageYears >= 1 && isBuildable(cx+2, cy) {
		buildings = append(buildings, Building{Kind: emblem, X: cx + 2, Y: cy, Level: centerLevel})
	}

	// Full mature urban sprawl target (dense neighborhoods: ~18-26 for personal repos -> ~115 for mega-repos!)
	logMag := math.Log10(float64(max(1, r.StargazersCount+r.ForksCount*2+r.Size/250+1)))
	matureCount := int(math.Round(16 + logMag*19.0))
	if matureCount > 120 {
		matureCount = 120
	}

	// Age growth multiplier: starts as small pioneer settlement in its founding year (if old repo),
	// and grows richly year by year; brand-new active repos still build a proper town!
	var ageFrac float64
	switch {
	case ageYears <= 0:
		ageFrac = 0.55
	case ageYears == 1:
		ageFrac = 0.72
	case ageYears == 2:
		ageFrac = 0.88
	default:
		ageFrac = 1.0
	}
	targetCount := max(6, int(math.Round(float64(matureCount)*ageFrac)))

	// Dense organic spiraling urban layout (step 1-2 tiles so cities look like real sprawling towns!)
	extras := []string{"house", "tavern", "market", "temple", "tower", "house", "monument", "house", "wall", "tower"}
	placed := 0
	for ring := 1; ring <= 14 && placed < targetCount; ring++ {
		for dx := -ring; dx <= ring && placed < targetCount; dx++ {
			for dy := -ring; dy <= ring && placed < targetCount; dy++ {
				if math.Abs(float64(dx)) != float64(ring) && math.Abs(float64(dy)) != float64(ring) {
					continue
				}
				// Checkerboard-organic density so buildings pack naturally without overlapping
				if (dx+dy)%2 != 0 && ring > 1 {
					continue
				}
				bx, by := cx+dx, cy+dy
				if (dx == 0 && dy == 0) || (dx == 2 && dy == 0) || !isBuildable(bx, by) {
					continue
				}
				buildings = append(buildings, Building{
					Kind:  extras[placed%len(extras)],
					X:     bx,
					Y:     by,
					Level: max(1, centerLevel-ring/5),
				})
				placed++
			}
		}
	}
	return buildings
}

// buildRoads connects settlements with a Prim MST and routes each road with Dijkstra
// so roads wind naturally around mountains, volcanoes, and ocean bays.
func buildRoads(island IslandGrid, settlements []Settlement) []Road {
	n := len(settlements)
	if n < 2 {
		return []Road{}
	}

	inTree := make([]bool, n)
	inTree[0] = true
	roads := make([]Road, 0, n-1)

	for edges := 0; edges < n-1; edges++ {
		bestU, bestV := -1, -1
		bestDist := math.MaxFloat64
		for u := 0; u < n; u++ {
			if !inTree[u] {
				continue
			}
			for v := 0; v < n; v++ {
				if inTree[v] {
					continue
				}
				d := math.Hypot(float64(settlements[u].X-settlements[v].X), float64(settlements[u].Y-settlements[v].Y))
				if d < bestDist {
					bestDist = d
					bestU, bestV = u, v
				}
			}
		}
		if bestU == -1 || bestV == -1 {
			break
		}
		inTree[bestV] = true
		roads = append(roads, Road{
			FromSettlementID: settlements[bestU].ID,
			ToSettlementID:   settlements[bestV].ID,
			Points:           dijkstraPath(island, settlements[bestU].X, settlements[bestU].Y, settlements[bestV].X, settlements[bestV].Y),
		})
	}
	return roads
}

func tileMoveCost(tile int) int {
	switch tile {
	case TilePlains, TileSand:
		return 10
	case TileForest:
		return 18
	case TileHills:
		return 45
	case TileWater:
		return 450
	case TileDeepWater:
		return 1500
	case TileMountain:
		return 1200
	case TileVolcanic:
		return 5000
	default:
		return 100
	}
}

func dijkstraPath(island IslandGrid, x0, y0, x1, y1 int) []GridPoint {
	w, h := island.Width, island.Height
	total := w * h
	start := y0*w + x0
	goal := y1*w + x1

	const inf = 1 << 30
	dist := make([]int, total)
	prev := make([]int, total)
	for i := range dist {
		dist[i] = inf
		prev[i] = -1
	}
	dist[start] = 0

	// Lightweight binary min-heap for fast 128x128 pathfinding
	type item struct{ idx, cost int }
	heap := []item{{idx: start, cost: 0}}
	push := func(it item) {
		heap = append(heap, it)
		i := len(heap) - 1
		for i > 0 {
			p := (i - 1) / 2
			if heap[p].cost <= heap[i].cost {
				break
			}
			heap[p], heap[i] = heap[i], heap[p]
			i = p
		}
	}
	pop := func() item {
		top := heap[0]
		last := heap[len(heap)-1]
		heap = heap[:len(heap)-1]
		if len(heap) > 0 {
			heap[0] = last
			i := 0
			for {
				l, r := 2*i+1, 2*i+2
				sm := i
				if l < len(heap) && heap[l].cost < heap[sm].cost {
					sm = l
				}
				if r < len(heap) && heap[r].cost < heap[sm].cost {
					sm = r
				}
				if sm == i {
					break
				}
				heap[i], heap[sm] = heap[sm], heap[i]
				i = sm
			}
		}
		return top
	}

	dirs := [8][3]int{
		{1, 0, 10}, {-1, 0, 10}, {0, 1, 10}, {0, -1, 10},
		{1, 1, 14}, {-1, 1, 14}, {1, -1, 14}, {-1, -1, 14},
	}

	for len(heap) > 0 {
		cur := pop()
		if cur.cost > dist[cur.idx] {
			continue
		}
		if cur.idx == goal {
			break
		}
		cx, cy := cur.idx%w, cur.idx/w
		for _, d := range dirs {
			nx, ny := cx+d[0], cy+d[1]
			if nx < 1 || ny < 1 || nx >= w-1 || ny >= h-1 {
				continue
			}
			nIdx := ny*w + nx
			step := (tileMoveCost(island.Tiles[nIdx]) * d[2]) / 10
			nc := cur.cost + step
			if nc < dist[nIdx] {
				dist[nIdx] = nc
				prev[nIdx] = cur.idx
				push(item{idx: nIdx, cost: nc})
			}
		}
	}

	if prev[goal] == -1 {
		return smoothPath(x0, y0, x1, y1)
	}

	var rev []GridPoint
	for cur := goal; cur != -1; cur = prev[cur] {
		rev = append(rev, GridPoint{X: cur % w, Y: cur / w})
	}
	pts := make([]GridPoint, len(rev))
	for i := range rev {
		pts[i] = rev[len(rev)-1-i]
	}
	return pts
}

// smoothPath uses Bresenham-style stepping for organic diagonal roads instead of rigid L-bends.
func smoothPath(x0, y0, x1, y1 int) []GridPoint {
	pts := []GridPoint{{X: x0, Y: y0}}
	dx := int(math.Abs(float64(x1 - x0)))
	dy := int(math.Abs(float64(y1 - y0)))
	sx := -1
	if x0 < x1 {
		sx = 1
	}
	sy := -1
	if y0 < y1 {
		sy = 1
	}
	err := dx - dy
	x, y := x0, y0
	for x != x1 || y != y1 {
		e2 := 2 * err
		if e2 > -dy {
			err -= dy
			x += sx
		}
		if e2 < dx {
			err += dx
			y += sy
		}
		pts = append(pts, GridPoint{X: x, Y: y})
	}
	return pts
}

func buildWars(seed int64, stats KingdomStats, settlements []Settlement, roads []Road) []WarCampaign {
	var active []Settlement
	langs := map[string]int{}
	for _, s := range settlements {
		if s.Kind != "ruins" {
			active = append(active, s)
			if s.Language != "" && s.Language != "Unknown" {
				langs[s.Language]++
			}
		}
	}
	if len(active) < 2 {
		return []WarCampaign{}
	}

	// Determine war count organically from real GitHub tension (0, 1, or 2 wars)
	tension := 0
	if stats.OpenIssues >= 40 {
		tension += 3
	} else if stats.OpenIssues >= 12 {
		tension += 2
	} else if stats.OpenIssues >= 4 {
		tension += 1
	}
	if stats.OpenPRs >= 4 {
		tension += 1
	}
	if len(langs) >= 4 && len(active) >= 8 {
		tension += 2
	} else if len(langs) >= 2 && len(active) >= 4 {
		tension += 1
	}

	maxWars := 0
	switch {
	case tension >= 5:
		maxWars = 2
	case tension >= 2:
		maxWars = 1
	default:
		// Peaceful realm! (Deterministic 25% chance of a single border skirmish if >= 4 active repos)
		if len(active) >= 4 && (seed%4 == 0) {
			maxWars = 1
		}
	}
	if maxWars == 0 {
		return []WarCampaign{}
	}

	// Build adjacency for road pathfinding between settlements
	adj := map[string][]Road{}
	for _, r := range roads {
		adj[r.FromSettlementID] = append(adj[r.FromSettlementID], r)
		revPts := make([]GridPoint, len(r.Points))
		for i := range r.Points {
			revPts[i] = r.Points[len(r.Points)-1-i]
		}
		adj[r.ToSettlementID] = append(adj[r.ToSettlementID], Road{
			FromSettlementID: r.ToSettlementID,
			ToSettlementID:   r.FromSettlementID,
			Points:           revPts,
		})
	}

	findRoadPath := func(a, b Settlement) []GridPoint {
		// BFS over MST road graph
		type node struct {
			id   string
			path []GridPoint
		}
		visited := map[string]bool{a.ID: true}
		q := []node{{id: a.ID, path: []GridPoint{{X: a.X, Y: a.Y}}}}
		for len(q) > 0 {
			cur := q[0]
			q = q[1:]
			if cur.id == b.ID {
				return cur.path
			}
			for _, edge := range adj[cur.id] {
				if visited[edge.ToSettlementID] {
					continue
				}
				visited[edge.ToSettlementID] = true
				nextPath := make([]GridPoint, 0, len(cur.path)+len(edge.Points))
				nextPath = append(nextPath, cur.path...)
				if len(edge.Points) > 1 {
					nextPath = append(nextPath, edge.Points[1:]...)
				}
				q = append(q, node{id: edge.ToSettlementID, path: nextPath})
			}
		}
		return smoothPath(a.X, a.Y, b.X, b.Y)
	}

	warNames := []string{
		"Campaña del Acero",
		"Guerra de las Fronteras",
		"Sitio de la Corona",
		"Disputa de los Gremios",
		"Cruzada de la Forja",
	}

	var wars []WarCampaign
	used := map[string]bool{}

	for wIdx := 0; wIdx < maxWars; wIdx++ {
		var attacker, defender Settlement
		found := false
		cause := "ambition"

		// Prefer rival cities of different languages first
		for i := 0; i < len(active) && !found; i++ {
			if used[active[i].ID] {
				continue
			}
			for j := i + 1; j < len(active); j++ {
				if used[active[j].ID] {
					continue
				}
				if active[i].Language != active[j].Language {
					attacker, defender = active[i], active[j]
					cause = "language_rivalry"
					found = true
					break
				}
			}
		}

		// Fallback: highest-tier unused pair
		if !found {
			for i := 0; i < len(active) && !found; i++ {
				if used[active[i].ID] {
					continue
				}
				for j := i + 1; j < len(active); j++ {
					if used[active[j].ID] {
						continue
					}
					attacker, defender = active[i], active[j]
					if defender.OpenIssues > 10 || attacker.OpenIssues > 10 {
						cause = "issue_unrest"
					}
					found = true
					break
				}
			}
		}

		if !found {
			break
		}
		used[attacker.ID] = true
		used[defender.ID] = true

		wSeed := hashSeed(fmt.Sprintf("%d:war:%s:%s", seed, attacker.ID, defender.ID))
		phases := []string{"marching", "skirmish", "siege"}
		phase := phases[int(wSeed%int64(len(phases)))]
		durationDays := 18 + int(wSeed%72) // Prolonged 18-90 day campaign

		wars = append(wars, WarCampaign{
			ID:               fmt.Sprintf("war-%x", uint64(wSeed)),
			Name:             warNames[int(wSeed%int64(len(warNames)))],
			Cause:            cause,
			Phase:            phase,
			AttackerID:       attacker.ID,
			DefenderID:       defender.ID,
			AttackerName:     attacker.DisplayName,
			DefenderName:     defender.DisplayName,
			AttackerStrength: attacker.Population + attacker.Stars*2,
			DefenderStrength: defender.Population + defender.Stars*2 + defender.Tier*40,
			DurationDays:     durationDays,
			Path:             findRoadPath(attacker, defender),
		})
	}

	return wars
}

func generateEvents(login string, era, viewingYear, currentYear, newInYear int, stats KingdomStats, weather WeatherState, settlements []Settlement, wars []WarCampaign, now time.Time) []ChronicleEvent {
	var events []ChronicleEvent
	mkID := func(tag string) string {
		return fmt.Sprintf("ev-%x", uint64(hashSeed(fmt.Sprintf("%s:%d:%d:%s", login, era, viewingYear, tag))))
	}

	if viewingYear < currentYear {
		events = append(events, ChronicleEvent{
			ID:         mkID("annal"),
			TKey:       "history.year_summary",
			Priority:   6,
			OccurredAt: now,
			Params: map[string]any{
				"year":     viewingYear,
				"era":      era,
				"newRepos": newInYear,
				"total":    len(settlements),
			},
		})
	}

	if len(settlements) > 0 {
		capS := settlements[0]
		events = append(events, ChronicleEvent{
			ID:           mkID("capital"),
			TKey:         "realm.capital_stands",
			Priority:     5,
			OccurredAt:   now,
			SettlementID: capS.ID,
			X:            capS.X,
			Y:            capS.Y,
			Params: map[string]any{
				"settlement": capS.DisplayName,
				"language":   capS.Language,
				"stars":      capS.Stars,
			},
		})
	}

	if stats.RecentCommits > 0 {
		events = append(events, ChronicleEvent{
			ID:         mkID("commits"),
			TKey:       "activity.commits_forged",
			Priority:   4,
			OccurredAt: now.Add(-1 * time.Minute),
			Params: map[string]any{
				"commits": stats.RecentCommits,
			},
		})
	}

	if stats.MergedPRs > 0 {
		events = append(events, ChronicleEvent{
			ID:         mkID("prs"),
			TKey:       "activity.treaties_merged",
			Priority:   4,
			OccurredAt: now.Add(-2 * time.Minute),
			Params: map[string]any{
				"mergedPrs": stats.MergedPRs,
			},
		})
	}

	if weather.Condition != "clear" {
		events = append(events, ChronicleEvent{
			ID:         mkID("weather:" + weather.Condition),
			TKey:       "weather." + weather.Condition,
			Priority:   3,
			OccurredAt: now.Add(-3 * time.Minute),
			Params: map[string]any{
				"openIssues": stats.OpenIssues,
			},
		})
	}

	if stats.ArchivedRepos > 0 {
		events = append(events, ChronicleEvent{
			ID:         mkID("ruins"),
			TKey:       "realm.ruins_count",
			Priority:   2,
			OccurredAt: now.Add(-4 * time.Minute),
			Params: map[string]any{
				"count": stats.ArchivedRepos,
			},
		})
	}

	for _, w := range wars {
		var dx, dy int
		if len(w.Path) > 0 {
			last := w.Path[len(w.Path)-1]
			dx, dy = last.X, last.Y
		}
		events = append(events, ChronicleEvent{
			ID:           mkID("war:" + w.ID),
			TKey:         "war.campaign_active",
			Priority:     5,
			OccurredAt:   now.Add(-30 * time.Second),
			SettlementID: w.DefenderID,
			X:            dx,
			Y:            dy,
			Params: map[string]any{
				"warName":  w.Name,
				"attacker": w.AttackerName,
				"defender": w.DefenderName,
				"days":     w.DurationDays,
			},
		})
	}

	return events
}

func fallbackStr(s, fb string) string {
	if strings.TrimSpace(s) == "" {
		return fb
	}
	return s
}
