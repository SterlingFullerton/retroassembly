package library

import (
	"context"
	"sort"
	"strings"

	"retroassembly/server/internal/db"
)

// PlayersFilter is what a game list is narrowed to. Its players: only games for at least Min players, from the most
// players each game is known to have. With Consoles set, only games on those consoles too: the ones with at least Min
// controllers, so the list is what that many can play together here. A game whose players aren't known is left out of
// a list filtered by them. Its genres and publishers: only games of one of the genres and from one of the publishers,
// where UnknownValue stands for the games that have none
type PlayersFilter struct {
	Min        int
	Consoles   []string
	Genres     []string
	Publishers []string
}

// UnknownValue is, among a list's genres or publishers, the games without one
const UnknownValue = "-"

// A game's genres are kept as one text, with commas between them: this is it with a comma at each end and none of the
// spaces after them, so that a genre between commas is found in it whole
const genresBetweenCommas = `(',' || replace(coalesce(roms.game_genres, ''), ', ', ',') || ',')`

// valuesClause is the condition that a game has one of values, where having a value is has (with one argument) and
// having none is none
func valuesClause(values []string, has, none string) (string, []any) {
	var either []string
	var arguments []any
	for _, value := range values {
		if value == UnknownValue {
			either = append(either, none)
			continue
		}
		either, arguments = append(either, has), append(arguments, value)
	}
	if len(either) == 0 {
		return "", nil
	}
	return "(" + strings.Join(either, " OR ") + ")", arguments
}

// The condition and its arguments, or nothing when the list isn't filtered
func (f PlayersFilter) clause() (string, []any) {
	var all []string
	var arguments []any
	if f.Min > 0 {
		all, arguments = append(all, "roms.game_players >= ?"), append(arguments, f.Min)
		if f.Consoles != nil {
			if len(f.Consoles) == 0 {
				return "0", nil
			}
			all = append(all, "roms.platform IN ("+placeholders(len(f.Consoles))+")")
			arguments = append(arguments, strings2any(f.Consoles)...)
		}
	}
	if clause, values := valuesClause(f.Genres, `instr(`+genresBetweenCommas+`, ',' || ? || ',') > 0`,
		`trim(coalesce(roms.game_genres, '')) = ''`); clause != "" {
		all, arguments = append(all, clause), append(arguments, values...)
	}
	if clause, values := valuesClause(f.Publishers, `roms.game_publisher = ?`,
		`trim(coalesce(roms.game_publisher, '')) = ''`); clause != "" {
		all, arguments = append(all, clause), append(arguments, values...)
	}
	return strings.Join(all, " AND "), arguments
}

// keep is those of ids, in their order, the filter lets through
func (f PlayersFilter) keep(ctx context.Context, scope Scope, ids []string) ([]string, error) {
	clause, arguments := f.clause()
	if clause == "" || len(ids) == 0 {
		return ids, nil
	}
	rows, err := scope.Database.QueryContext(ctx, `SELECT roms.id FROM roms
		WHERE roms.id IN (SELECT value FROM json_each(?)) AND `+clause,
		append([]any{string(mustJSON(ids))}, arguments...)...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	kept := map[string]bool{}
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		kept[id] = true
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	result := []string{}
	for _, id := range ids {
		if kept[id] {
			result = append(result, id)
		}
	}
	return result, nil
}

// PlayersFilterFor is the filter a list's address asks for: at least players (2 to 4; anything else is no filter),
// on the consoles with that many controllers when together is set (consolePlayers is each console's controllers)
func PlayersFilterFor(players int, together bool, consolePlayers map[string]int) PlayersFilter {
	if players < 2 || players > 4 {
		return PlayersFilter{}
	}
	filter := PlayersFilter{Min: players}
	if together {
		filter.Consoles = []string{}
		for console, count := range consolePlayers {
			if count >= players {
				filter.Consoles = append(filter.Consoles, console)
			}
		}
	}
	return filter
}

// FacetValue is a genre or a publisher among a list's games, and how many of the games have it. UnknownValue is the
// games with none
type FacetValue struct {
	Count int    `json:"count"`
	Value string `json:"value"`
}

// ListFacets is the genres and the publishers of a list's games, to filter it by: the most common first
type ListFacets struct {
	Genres     []FacetValue `json:"genres"`
	Publishers []FacetValue `json:"publishers"`
}

// Facets is the genres and publishers of the games of a list: a console's, or every console's, and only the
// favorites when that's the list. A game with several genres counts under each. They're what the list has before
// any filter narrows it, so a choice never takes the other choices away
func Facets(ctx context.Context, scope Scope, platforms []string, platform string, favorite bool) (*ListFacets, error) {
	where := []string{"roms.user_id = ?", "roms.status = ?", listedOnce}
	arguments := []any{scope.User.ID, scope.LibraryOwnerID, db.StatusNormal}
	if platform != "" {
		where, arguments = append(where, "roms.platform = ?"), append(arguments, platform)
	} else {
		where = append(where, "roms.platform IN ("+placeholders(len(platforms))+")")
		arguments = append(arguments, strings2any(platforms)...)
	}
	if favorite {
		where = append(where, "favorites.id IS NOT NULL")
	}
	rows, err := scope.Database.QueryContext(ctx, `SELECT trim(coalesce(roms.game_genres, '')),
		trim(coalesce(roms.game_publisher, '')), count(*) FROM roms `+favoriteJoin()+` WHERE `+
		strings.Join(where, " AND ")+` GROUP BY 1, 2`, arguments...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	genres, publishers := map[string]int{}, map[string]int{}
	for rows.Next() {
		var genreText, publisher string
		var count int
		if err := rows.Scan(&genreText, &publisher, &count); err != nil {
			return nil, err
		}
		if publisher == "" {
			publisher = UnknownValue
		}
		publishers[publisher] += count
		named := false
		for _, genre := range strings.Split(genreText, ",") {
			if genre = strings.TrimSpace(genre); genre != "" {
				genres[genre] += count
				named = true
			}
		}
		if !named {
			genres[UnknownValue] += count
		}
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return &ListFacets{Genres: facetValues(genres), Publishers: facetValues(publishers)}, nil
}

// facetValues is the values with their counts, the most common first and then by name, with the unknown last
func facetValues(counts map[string]int) []FacetValue {
	values := []FacetValue{}
	for value, count := range counts {
		values = append(values, FacetValue{Count: count, Value: value})
	}
	sort.Slice(values, func(i, j int) bool {
		a, b := values[i], values[j]
		if (a.Value == UnknownValue) != (b.Value == UnknownValue) {
			return b.Value == UnknownValue
		}
		if a.Count != b.Count {
			return a.Count > b.Count
		}
		return a.Value < b.Value
	})
	return values
}
