package library

import (
	"cmp"
	"context"
	"database/sql"
	"slices"
	"strings"
	"time"

	"retroassembly/server/internal/auth"
	"retroassembly/server/internal/db"
	"retroassembly/server/internal/ids"
)

// The most one report of playtime adds: the minute between reports, with room for a late one
const maxPlayTimeReport = 90

// How many games each of the stats' lists has
const (
	mostPlayedCount = 10
)

// AddPlayTime adds seconds the user played a game to its total. A report never adds more than the time since the last
// one (with a few seconds to spare), so two pages playing the same game, or a page that reports too often, add no more
// than the time that passed
func AddPlayTime(ctx context.Context, scope Scope, romID string, seconds float64) error {
	rom, err := FindRom(ctx, scope, romID)
	if err != nil {
		return err
	}
	added := int64(min(max(seconds, 0), maxPlayTimeReport))
	if added == 0 {
		return nil
	}
	now := db.Millis(time.Now())
	_, err = scope.Database.ExecContext(ctx, `
		INSERT INTO play_time (platform, rom_id, seconds, user_id, created_at, id, status, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT (user_id, rom_id) DO UPDATE SET
			seconds = play_time.seconds + min(excluded.seconds, max(0, (excluded.updated_at - play_time.updated_at) / 1000 + 5)),
			updated_at = excluded.updated_at`,
		rom.Platform, rom.ID, added, scope.User.ID, now, ids.New(), db.StatusNormal, now)
	return err
}

// PlayedGame is one game in an account's stats: how long and how often it was played, and when last
type PlayedGame struct {
	LastPlayedAt auth.JSTime `json:"lastPlayedAt"`
	Launches     int64       `json:"launches"`
	Rom          Object      `json:"rom"`
	Seconds      int64       `json:"seconds"`
}

// PlayedGroup is a console or a genre in an account's stats, with the time and starts of its games
type PlayedGroup struct {
	Launches int64  `json:"launches"`
	Name     string `json:"name"`
	Seconds  int64  `json:"seconds"`
}

// AccountStats is what an account has played: its totals, when it last played, its most played games, and the
// consoles and genres it plays most
type AccountStats struct {
	Consoles      []PlayedGroup `json:"consoles"`
	Favorites     int64         `json:"favorites"`
	FirstPlayedAt *auth.JSTime  `json:"firstPlayedAt"`
	LastPlayedAt  *auth.JSTime  `json:"lastPlayedAt"`
	GamesPlayed   int64         `json:"gamesPlayed"`
	GamesStarted  int64         `json:"gamesStarted"`
	Genres        []PlayedGroup `json:"genres"`
	MostPlayed    []PlayedGame  `json:"mostPlayed"`
	PlaySeconds   int64         `json:"playSeconds"`
	SaveStates    int64         `json:"saveStates"`
}

type playedRow struct {
	genres, platform, romID string
	last, launches, seconds int64
	listed                  bool
}

// Stats is what the account with this id has played, from its playtime and every game it started, those taken off its
// play history too. The totals count every game; the lists only games still in the library, as the scope's user sees
// them
func Stats(ctx context.Context, scope Scope, userID string) (*AccountStats, error) {
	stats := &AccountStats{
		Consoles: []PlayedGroup{}, Genres: []PlayedGroup{}, MostPlayed: []PlayedGame{},
	}
	var first sql.NullInt64
	err := scope.Database.QueryRowContext(ctx, `
		SELECT
			(SELECT coalesce(sum(seconds), 0) FROM play_time WHERE user_id = ?1),
			(SELECT count(*) FROM launch_records WHERE user_id = ?1),
			(SELECT min(created_at) FROM launch_records WHERE user_id = ?1),
			(SELECT count(*) FROM states WHERE user_id = ?1 AND status = ?2),
			(SELECT count(*) FROM favorites WHERE user_id = ?1 AND status = ?2)`,
		userID, db.StatusNormal,
	).Scan(&stats.PlaySeconds, &stats.GamesStarted, &first, &stats.SaveStates, &stats.Favorites)
	if err != nil {
		return nil, err
	}
	if first.Valid {
		when := auth.JSTime(db.Time(first.Int64))
		stats.FirstPlayedAt = &when
	}

	rows, err := scope.Database.QueryContext(ctx, `
		SELECT played.rom_id, sum(played.seconds), sum(played.launches), max(played.last),
			coalesce(roms.platform, ''), coalesce(roms.game_genres, ''), roms.id IS NOT NULL
		FROM (
			SELECT rom_id, seconds, 0 AS launches, updated_at AS last FROM play_time WHERE user_id = ?1
			UNION ALL
			SELECT rom_id, 0, count(*), max(created_at) FROM launch_records WHERE user_id = ?1 GROUP BY rom_id
		) played
		LEFT JOIN roms ON roms.id = played.rom_id AND roms.status = ?2 AND roms.user_id = ?3
		GROUP BY played.rom_id`, userID, db.StatusNormal, scope.LibraryOwnerID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var played []playedRow
	for rows.Next() {
		var row playedRow
		if err := rows.Scan(&row.romID, &row.seconds, &row.launches, &row.last, &row.platform, &row.genres,
			&row.listed); err != nil {
			return nil, err
		}
		played = append(played, row)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	stats.GamesPlayed = int64(len(played))
	if last := slices.MaxFunc(append(played, playedRow{}), func(a, b playedRow) int { return cmp.Compare(a.last, b.last) }); last.last > 0 {
		when := auth.JSTime(db.Time(last.last))
		stats.LastPlayedAt = &when
	}

	consoles, genres := map[string]*PlayedGroup{}, map[string]*PlayedGroup{}
	var listed []playedRow
	for _, row := range played {
		if !row.listed {
			continue
		}
		listed = append(listed, row)
		addToGroup(consoles, row.platform, row)
		for genre := range strings.SplitSeq(row.genres, ",") {
			if genre = strings.TrimSpace(genre); genre != "" {
				addToGroup(genres, genre, row)
			}
		}
	}
	stats.Consoles = rankedGroups(consoles)
	stats.Genres = rankedGroups(genres)

	// Most played by time, then by starts, as time was only counted from when it began to be
	mostPlayed := slices.Clone(listed)
	slices.SortStableFunc(mostPlayed, func(a, b playedRow) int {
		return cmp.Or(cmp.Compare(b.seconds, a.seconds), cmp.Compare(b.launches, a.launches), cmp.Compare(b.last, a.last))
	})
	mostPlayed = mostPlayed[:min(len(mostPlayed), mostPlayedCount)]

	var romIDs []string
	for _, row := range mostPlayed {
		romIDs = append(romIDs, row.romID)
	}
	roms, err := romsByIDs(ctx, scope, romIDs)
	if err != nil {
		return nil, err
	}
	byID := map[string]Object{}
	for _, rom := range roms {
		byID[rom.Get("id").(string)] = rom
	}
	stats.MostPlayed = playedGames(mostPlayed, byID)
	return stats, nil
}

// StatsRoms is every game the stats list, for their covers to be added
func (s *AccountStats) StatsRoms() []Object {
	roms := make([]Object, 0, len(s.MostPlayed))
	for _, game := range s.MostPlayed {
		roms = append(roms, game.Rom)
	}
	return roms
}

func addToGroup(groups map[string]*PlayedGroup, name string, row playedRow) {
	group, ok := groups[name]
	if !ok {
		group = &PlayedGroup{Name: name}
		groups[name] = group
	}
	group.Seconds += row.seconds
	group.Launches += row.launches
}

// rankedGroups is the groups most played first, by time and then by starts
func rankedGroups(groups map[string]*PlayedGroup) []PlayedGroup {
	ranked := make([]PlayedGroup, 0, len(groups))
	for _, group := range groups {
		ranked = append(ranked, *group)
	}
	slices.SortFunc(ranked, func(a, b PlayedGroup) int {
		return cmp.Or(cmp.Compare(b.Seconds, a.Seconds), cmp.Compare(b.Launches, a.Launches), strings.Compare(a.Name, b.Name))
	})
	return ranked
}

func playedGames(rows []playedRow, roms map[string]Object) []PlayedGame {
	games := []PlayedGame{}
	for _, row := range rows {
		if rom, ok := roms[row.romID]; ok {
			games = append(games, PlayedGame{
				LastPlayedAt: auth.JSTime(db.Time(row.last)), Launches: row.launches, Rom: rom, Seconds: row.seconds,
			})
		}
	}
	return games
}
