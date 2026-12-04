package library

import (
	"context"
)

// PlayersFilter is a game list's players: only games for at least Min players, from the most players each game is
// known to have. With Consoles set, only games on those consoles too: the ones with at least Min controllers, so the
// list is what that many can play together here. A game whose players aren't known is left out of a filtered list
type PlayersFilter struct {
	Min      int
	Consoles []string
}

// The condition and its arguments, or nothing when the list isn't filtered
func (f PlayersFilter) clause() (string, []any) {
	if f.Min <= 0 {
		return "", nil
	}
	clause := "roms.game_players >= ?"
	arguments := []any{f.Min}
	if f.Consoles != nil {
		if len(f.Consoles) == 0 {
			return "0", nil
		}
		clause += " AND roms.platform IN (" + placeholders(len(f.Consoles)) + ")"
		arguments = append(arguments, strings2any(f.Consoles)...)
	}
	return clause, arguments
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
