package sim

import (
	"fmt"
	"strings"
)

var (
	realmPrefixes = []string{"Val", "Aethel", "Khor", "Sol", "Vael", "Eld", "Nyr", "Thal", "Orin", "Drak"}
	realmSuffixes = []string{"gard", "mere", "haven", "spire", "reach", "hold", "crest", "vale", "holm", "fell"}

	regionAdj  = []string{"Ashen", "Emerald", "Silver", "Mist", "Obsidian", "Golden", "Whispering", "Storm", "Sunlit", "Iron"}
	regionNoun = []string{"Marches", "Lowlands", "Highlands", "Coast", "Woods", "Basin", "Peaks", "Shore", "Glade", "Reach"}

	cityPrefixes = []string{"Port", "Fort", "High", "New", "Old", "Black", "White", "Red", "Star", "Frost"}
	cityRoots    = []string{"forge", "watch", "haven", "spire", "brook", "gate", "bridge", "keep", "crown", "wood"}
)

func generateRealmName(seed int64) string {
	p := realmPrefixes[int(seed%int64(len(realmPrefixes)))]
	s := realmSuffixes[int((seed/13)%int64(len(realmSuffixes)))]
	return p + s
}

func generateRegionName(seed int64) string {
	a := regionAdj[int(seed%int64(len(regionAdj)))]
	n := regionNoun[int((seed/17)%int64(len(regionNoun)))]
	return a + " " + n
}

func generateSettlementLoreName(seed int64) string {
	p := cityPrefixes[int(seed%int64(len(cityPrefixes)))]
	r := cityRoots[int((seed/19)%int64(len(cityRoots)))]
	return p + r
}

func generateMotto(seed int64, dominantLang string) string {
	mottos := []string{
		"Forged in %s, tempered by time.",
		"By %s and steel, the realm endures.",
		"From humble commits, empires rise.",
		"Where %s shines, the banners hold.",
	}
	tpl := mottos[int(seed%int64(len(mottos)))]
	if strings.Contains(tpl, "%s") {
		return fmt.Sprintf(tpl, fallbackStr(dominantLang, "code"))
	}
	return tpl
}

// RenderEventText formats a structured ChronicleEvent into Spanish ("es") or English ("en").
func RenderEventText(tkey string, params map[string]any, lang string) string {
	if lang != "en" {
		lang = "es"
	}
	str := func(k string) string {
		if params == nil {
			return ""
		}
		if v, ok := params[k]; ok {
			return fmt.Sprint(v)
		}
		return ""
	}

	switch tkey {
	case "realm.capital_stands":
		if lang == "en" {
			return fmt.Sprintf("The capital %s stands proud in %s stone (%s stars).", str("settlement"), str("language"), str("stars"))
		}
		return fmt.Sprintf("La capital %s se alza en piedra de %s (%s estrellas).", str("settlement"), str("language"), str("stars"))
	case "activity.commits_forged":
		if lang == "en" {
			return fmt.Sprintf("Scribes and smiths forged %s recent commits across the realm.", str("commits"))
		}
		return fmt.Sprintf("Los escribas y herreros forjaron %s commits recientes en todo el reino.", str("commits"))
	case "activity.treaties_merged":
		if lang == "en" {
			return fmt.Sprintf("Caravans arrived with %s merged treaties expanding the borders.", str("mergedPrs"))
		}
		return fmt.Sprintf("Las caravanas sellaron %s tratados (PRs mergeados) que expanden las fronteras.", str("mergedPrs"))
	case "weather.wildfire":
		if lang == "en" {
			return fmt.Sprintf("Wildfires flare across the province under %s open issues.", str("openIssues"))
		}
		return fmt.Sprintf("Incendios recorren la provincia bajo el peso de %s issues abiertos.", str("openIssues"))
	case "weather.storm":
		if lang == "en" {
			return "A creative storm crackles over the Academy towers during a commit surge."
		}
		return "Una tormenta creativa relampaguea sobre la Academia por la ráfaga de commits."
	case "weather.golden":
		if lang == "en" {
			return "Golden light bathes the island during a prosperous streak."
		}
		return "Una era dorada ilumina la isla gracias a la racha de contribuciones."
	case "weather.fog":
		if lang == "en" {
			return "Quiet mist settles over the harbors while the realm rests in vigil."
		}
		return "Una niebla serena cubre los puertos mientras el reino permanece en vigilia."
	case "weather.rain":
		if lang == "en" {
			return "Steady rain falls as expedition caravans await review at the gates."
		}
		return "Cae una lluvia constante mientras las caravanas de PRs aguardan revisión."
	case "realm.ruins_count":
		if lang == "en" {
			return fmt.Sprintf("Ivy reclaims %s ancient archived ruins along the frontier.", str("count"))
		}
		return fmt.Sprintf("La hiedra cubre %s antiguas ruinas archivadas en la frontera.", str("count"))
	case "war.campaign_active":
		if lang == "en" {
			return fmt.Sprintf("⚔ %s (Day %s): Legions from %s march to besiege %s.", str("warName"), str("days"), str("attacker"), str("defender"))
		}
		return fmt.Sprintf("⚔ %s (Día %s): Las legiones de %s marchan para asediar %s.", str("warName"), str("days"), str("attacker"), str("defender"))
	case "history.year_summary":
		if lang == "en" {
			return fmt.Sprintf("📜 Year %s (Era %s): %s new settlements founded (%s total across the island).", str("year"), str("era"), str("newRepos"), str("total"))
		}
		return fmt.Sprintf("📜 Año %s (Era %s): Se fundaron %s nuevos asentamientos (%s en total en la isla).", str("year"), str("era"), str("newRepos"), str("total"))
	default:
		return tkey
	}
}
