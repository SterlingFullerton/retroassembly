// Package preference reads and saves a user's settings, as src/controllers/preference and src/constants/preference.ts
// do. Settings are kept as JSON objects, as the browser app sends and reads them.
package preference

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"maps"
	"slices"
	"sync"
	"time"

	"retroassembly/server/internal/db"
	"retroassembly/server/internal/ids"
)

// Object is a JSON object, read with its numbers kept as written
type Object = map[string]any

// Settings knows the defaults and the consoles, and remembers which consoles each library has
type Settings struct {
	defaults  Object
	platforms []string
	known     map[string]bool

	mutex sync.Mutex
	cache map[string]libraryPlatforms
}

type libraryPlatforms struct {
	at        time.Time
	platforms []string
}

// Decode reads JSON with its numbers kept as written
func Decode(content []byte) (any, error) {
	decoder := json.NewDecoder(bytes.NewReader(content))
	decoder.UseNumber()
	var value any
	if err := decoder.Decode(&value); err != nil {
		return nil, err
	}
	return value, nil
}

// Encode writes JSON as JavaScript's JSON.stringify does: <, > and & as they are, and no trailing newline
func Encode(value any) []byte {
	var buffer bytes.Buffer
	encoder := json.NewEncoder(&buffer)
	encoder.SetEscapeHTML(false)
	if err := encoder.Encode(value); err != nil {
		panic(err)
	}
	return bytes.TrimSuffix(buffer.Bytes(), []byte("\n"))
}

func New(defaultPreference []byte, platforms []string) (*Settings, error) {
	defaults, err := Decode(defaultPreference)
	if err != nil {
		return nil, err
	}
	object, ok := defaults.(Object)
	if !ok {
		return nil, errors.New("the default preference is not an object")
	}
	known := map[string]bool{}
	for _, name := range platforms {
		known[name] = true
	}
	return &Settings{cache: map[string]libraryPlatforms{}, defaults: object, known: known, platforms: platforms}, nil
}

// clone copies a JSON value all the way down
func clone(value any) any {
	switch v := value.(type) {
	case Object:
		result := make(Object, len(v))
		for key, item := range v {
			result[key] = clone(item)
		}
		return result
	case []any:
		result := make([]any, len(v))
		for i, item := range v {
			result[i] = clone(item)
		}
		return result
	}
	return value
}

// truthy is JavaScript's truthiness for a JSON value
func truthy(value any) bool {
	switch v := value.(type) {
	case nil:
		return false
	case bool:
		return v
	case string:
		return v != ""
	case json.Number:
		f, err := v.Float64()
		return err == nil && f != 0
	}
	return true
}

// Merge is source's values over target's, objects merged key
// by key, arrays replaced, and a null in source removing the key
func Merge(target, source Object) Object {
	result := maps.Clone(target)
	if result == nil {
		result = Object{}
	}
	for key, value := range source {
		switch v := value.(type) {
		case nil:
			delete(result, key)
		case []any:
			result[key] = slices.Clone(v)
		case Object:
			existing, _ := result[key].(Object)
			result[key] = Merge(existing, v)
		default:
			result[key] = v
		}
	}
	return result
}

func section(object Object, key string) Object {
	value, _ := object[key].(Object)
	return value
}

// Resolve is the user's own settings over the defaults. A keyboard mapping of their own
// replaces the default one whole, and a user who hasn't chosen their consoles gets the default ones
func (s *Settings) Resolve(user Object) Object {
	userPreference, _ := clone(user).(Object)
	if userPreference == nil {
		userPreference = Object{}
	}
	for _, key := range []string{"emulator", "ui", "input"} {
		if !truthy(userPreference[key]) {
			userPreference[key] = Object{}
		}
	}
	fallback := clone(s.defaults).(Object)
	if userInput := section(userPreference, "input"); userInput != nil && truthy(userInput["keyboardMapping"]) {
		if fallbackInput := section(fallback, "input"); fallbackInput != nil {
			delete(fallbackInput, "keyboardMapping")
		}
	}
	if ui := section(userPreference, "ui"); ui != nil && !truthy(ui["platforms"]) {
		delete(ui, "platforms")
	}
	return Merge(fallback, userPreference)
}

// Asked on every request, so kept for a short while; a console that gets its first games shows up within a minute
const libraryPlatformsMaxAge = time.Minute

// ForgetLibraryPlatforms has the consoles with games in a library looked up again at the next request: called once
// games are added to it or removed from it, so a console's first game shows at once rather than up to a minute later
func (s *Settings) ForgetLibraryPlatforms(libraryOwnerID string) {
	s.mutex.Lock()
	delete(s.cache, libraryOwnerID)
	s.mutex.Unlock()
}

// libraryPlatforms are the consoles that have games in a library, in the app's usual order
func (s *Settings) libraryPlatforms(ctx context.Context, database *sql.DB, libraryOwnerID string) ([]string, error) {
	s.mutex.Lock()
	cached, ok := s.cache[libraryOwnerID]
	s.mutex.Unlock()
	if ok && time.Since(cached.at) < libraryPlatformsMaxAge {
		return cached.platforms, nil
	}
	rows, err := database.QueryContext(ctx,
		`SELECT DISTINCT platform FROM roms WHERE user_id = ? AND status = ?`, libraryOwnerID, db.StatusNormal)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	found := map[string]bool{}
	for rows.Next() {
		var platform string
		if err := rows.Scan(&platform); err != nil {
			return nil, err
		}
		found[platform] = true
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	result := []string{}
	for _, name := range s.platforms {
		if found[name] {
			result = append(result, name)
		}
	}
	s.mutex.Lock()
	s.cache[libraryOwnerID] = libraryPlatforms{at: time.Now(), platforms: result}
	s.mutex.Unlock()
	return result, nil
}

// withLibraryPlatforms: a player who hasn't chosen their consoles sees every console with games in the library they
// use (the admin's, for a shared player), so new consoles show up as games arrive. A list they chose is kept as it is.
// A library with no games yet keeps the usual starting set
func (s *Settings) withLibraryPlatforms(ctx context.Context, database *sql.DB, resolved Object, chosen bool, libraryOwnerID string) (Object, error) {
	if chosen {
		return resolved, nil
	}
	platforms, err := s.libraryPlatforms(ctx, database, libraryOwnerID)
	if err != nil {
		return nil, err
	}
	if len(platforms) > 0 {
		values := make([]any, len(platforms))
		for i, name := range platforms {
			values[i] = name
		}
		section(resolved, "ui")["platforms"] = values
	}
	return resolved, nil
}

// row is a user_preferences row's settings, each column an object or nil
type row struct {
	emulator, input, ui Object
}

func readColumn(value sql.NullString) (Object, error) {
	if !value.Valid {
		return nil, nil
	}
	decoded, err := Decode([]byte(value.String))
	if err != nil {
		return nil, err
	}
	object, _ := decoded.(Object)
	return object, nil
}

func scanRow(scanner interface{ Scan(...any) error }) (*row, error) {
	var emulator, input, ui sql.NullString
	if err := scanner.Scan(&emulator, &input, &ui); err != nil {
		return nil, err
	}
	var r row
	var err error
	if r.emulator, err = readColumn(emulator); err != nil {
		return nil, err
	}
	if r.input, err = readColumn(input); err != nil {
		return nil, err
	}
	if r.ui, err = readColumn(ui); err != nil {
		return nil, err
	}
	return &r, nil
}

// object is the row as Resolve takes it: columns that are NULL are there, as null
func (r *row) object() Object {
	object := Object{"emulator": nil, "input": nil, "ui": nil}
	if r.emulator != nil {
		object["emulator"] = r.emulator
	}
	if r.input != nil {
		object["input"] = r.input
	}
	if r.ui != nil {
		object["ui"] = r.ui
	}
	return object
}

func chosenPlatforms(r *row) bool {
	return r != nil && r.ui != nil && truthy(r.ui["platforms"])
}

// Get is a user's settings, resolved: getPreference
func (s *Settings) Get(ctx context.Context, database *sql.DB, userID, libraryOwnerID string) (Object, error) {
	r, err := scanRow(database.QueryRowContext(ctx,
		`SELECT emulator, input, ui FROM user_preferences WHERE user_id = ? AND status = ? LIMIT 1`,
		userID, db.StatusNormal))
	if errors.Is(err, sql.ErrNoRows) {
		r, err = nil, nil
	}
	if err != nil {
		return nil, err
	}
	var user Object
	if r != nil {
		// Consoles the app no longer has are left out
		if platforms, ok := r.ui["platforms"].([]any); ok {
			kept := []any{}
			for _, platform := range platforms {
				if name, ok := platform.(string); ok && s.known[name] {
					kept = append(kept, name)
				}
			}
			r.ui["platforms"] = kept
		}
		user = r.object()
	}
	resolved, err := s.withLibraryPlatforms(ctx, database, s.Resolve(user), chosenPlatforms(r), libraryOwnerID)
	if err != nil {
		return nil, err
	}
	return withLibraryBioses(ctx, database, resolved, userID, libraryOwnerID)
}

// LibraryBioses is the BIOS files in a library owner's settings, by console
func LibraryBioses(ctx context.Context, database *sql.DB, libraryOwnerID string) (map[string][]any, error) {
	owner, err := scanRow(database.QueryRowContext(ctx,
		`SELECT emulator, input, ui FROM user_preferences WHERE user_id = ? AND status = ? LIMIT 1`,
		libraryOwnerID, db.StatusNormal))
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	bioses := map[string][]any{}
	for platform, value := range section(owner.emulator, "platform") {
		settings, _ := value.(Object)
		if list, _ := settings["bioses"].([]any); len(list) > 0 {
			bioses[platform] = list
		}
	}
	return bioses, nil
}

// biosFileIDs is the file ids of the BIOS files in a user's stored emulator settings
func biosFileIDs(emulator Object) map[string]bool {
	ids := map[string]bool{}
	for _, value := range section(emulator, "platform") {
		settings, _ := value.(Object)
		bioses, _ := settings["bioses"].([]any)
		for _, item := range bioses {
			if bios, ok := item.(Object); ok {
				if id, ok := bios["fileId"].(string); ok {
					ids[id] = true
				}
			}
		}
	}
	return ids
}

// BiosFileIDs is the file ids of the BIOS files in stored emulator settings, as the column keeps them: only those in a
// console's list of BIOS files. Any other text that looks like a file id is a setting, not a file
func BiosFileIDs(emulator string) []string {
	decoded, err := Decode([]byte(emulator))
	if err != nil {
		return nil
	}
	object, _ := decoded.(Object)
	var fileIDs []string
	for id := range biosFileIDs(object) {
		fileIDs = append(fileIDs, id)
	}
	slices.Sort(fileIDs)
	return fileIDs
}

// withOnlyOwnBioses leaves out of settings being saved the BIOS files the user didn't upload: those already in their
// settings, and the one just uploaded. Whoever has a BIOS file in their settings may download it, so a file id copied
// in from elsewhere would otherwise hand over someone else's file
func withOnlyOwnBioses(snippet, stored Object, newFileID string) {
	own := biosFileIDs(stored)
	if newFileID != "" {
		own[newFileID] = true
	}
	for _, value := range section(section(snippet, "emulator"), "platform") {
		settings, _ := value.(Object)
		bioses, ok := settings["bioses"].([]any)
		if !ok {
			continue
		}
		kept := []any{}
		for _, item := range bioses {
			if bios, _ := item.(Object); bios != nil {
				if id, _ := bios["fileId"].(string); own[id] {
					kept = append(kept, item)
				}
			}
		}
		settings["bioses"] = kept
	}
}

// withoutUnknownPlatforms leaves out of settings being saved the emulator settings of consoles the app doesn't have,
// whose names could otherwise end up in a BIOS file's path
func (s *Settings) withoutUnknownPlatforms(snippet Object) {
	platforms := section(section(snippet, "emulator"), "platform")
	for name := range platforms {
		if !s.known[name] {
			delete(platforms, name)
		}
	}
}

// withKnownEmulatorSettings leaves out of settings being saved the emulator settings the app doesn't have: those the
// defaults don't name, and a console's that its defaults don't. Anything a page sends is otherwise kept as it came
func (s *Settings) withKnownEmulatorSettings(snippet Object) {
	emulator := section(snippet, "emulator")
	defaults := section(s.defaults, "emulator")
	for key := range emulator {
		if _, known := defaults[key]; !known {
			delete(emulator, key)
		}
	}
	consoleKeys := Object{}
	for _, value := range section(defaults, "platform") {
		if settings, ok := value.(Object); ok {
			maps.Copy(consoleKeys, settings)
		}
	}
	for _, value := range section(emulator, "platform") {
		settings, _ := value.(Object)
		for key := range settings {
			if _, known := consoleKeys[key]; !known {
				delete(settings, key)
			}
		}
	}
}

// withoutSharedBioses leaves out of settings being saved the BIOS files marked shared, a mark only shown, never kept
func withoutSharedBioses(snippet Object) {
	for _, value := range section(section(snippet, "emulator"), "platform") {
		settings, _ := value.(Object)
		bioses, ok := settings["bioses"].([]any)
		if !ok {
			continue
		}
		own := []any{}
		for _, item := range bioses {
			if bios, _ := item.(Object); bios == nil || bios["shared"] != true {
				own = append(own, item)
			}
		}
		settings["bioses"] = own
	}
}

// withLibraryBioses gives everyone the server's BIOS files, which are kept in the library owner's settings: on every
// console, whatever is in their own. Each is marked shared, as it isn't theirs to remove; an admin, who may, is shown
// them without the mark (see Unshared)
func withLibraryBioses(ctx context.Context, database *sql.DB, resolved Object, userID, libraryOwnerID string) (Object, error) {
	if libraryOwnerID == "" || libraryOwnerID == userID {
		return resolved, nil
	}
	owned, err := LibraryBioses(ctx, database, libraryOwnerID)
	if err != nil {
		return nil, err
	}
	for platform, value := range section(section(resolved, "emulator"), "platform") {
		settings, ok := value.(Object)
		if !ok {
			continue
		}
		shared := []any{}
		if bioses, ok := owned[platform]; ok {
			shared = clone(bioses).([]any)
		}
		for _, item := range shared {
			if bios, ok := item.(Object); ok {
				bios["shared"] = true
			}
		}
		settings["bioses"] = shared
	}
	return resolved, nil
}

// Unshared is settings with their BIOS files not marked shared, for someone who may add and remove them
func Unshared(resolved Object) Object {
	for _, value := range section(section(resolved, "emulator"), "platform") {
		settings, _ := value.(Object)
		bioses, _ := settings["bioses"].([]any)
		for _, item := range bioses {
			if bios, ok := item.(Object); ok {
				delete(bios, "shared")
			}
		}
	}
	return resolved
}

// MergeBioses brings the BIOS files accounts kept in their own settings, from before the server kept one set for all,
// into the owner's: each that the owner has none of that name for, on that console. The accounts' own are then
// dropped. It's how many were brought in. With none left, as on every start after the first, it does nothing
func MergeBioses(ctx context.Context, database *sql.DB, libraryOwnerID string) (int, error) {
	if libraryOwnerID == "" {
		return 0, nil
	}
	transaction, err := database.BeginTx(ctx, nil)
	if err != nil {
		return 0, err
	}
	defer transaction.Rollback()
	rows, err := transaction.QueryContext(ctx,
		`SELECT user_id, emulator FROM user_preferences WHERE user_id != ? AND emulator LIKE '%"bioses"%' ORDER BY created_at ASC`,
		libraryOwnerID)
	if err != nil {
		return 0, err
	}
	others := map[string]Object{}
	var order []string
	for rows.Next() {
		var (
			userID   string
			emulator sql.NullString
		)
		if err := rows.Scan(&userID, &emulator); err != nil {
			rows.Close()
			return 0, err
		}
		settings, err := readColumn(emulator)
		if err != nil {
			rows.Close()
			return 0, err
		}
		others[userID] = settings
		order = append(order, userID)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return 0, err
	}

	// What each has, console by console, and whether there's anything to drop from their settings
	type addition struct {
		platform string
		bios     Object
	}
	var additions []addition
	changed := map[string]bool{}
	for _, userID := range order {
		for platform, value := range section(others[userID], "platform") {
			settings, _ := value.(Object)
			if _, has := settings["bioses"]; !has {
				continue
			}
			bioses, _ := settings["bioses"].([]any)
			for _, item := range bioses {
				if bios, ok := item.(Object); ok {
					additions = append(additions, addition{platform, bios})
				}
			}
			delete(settings, "bioses")
			changed[userID] = true
		}
	}
	if len(changed) == 0 {
		return 0, nil
	}

	var ownerEmulator sql.NullString
	err = transaction.QueryRowContext(ctx, `SELECT emulator FROM user_preferences WHERE user_id = ? LIMIT 1`, libraryOwnerID).
		Scan(&ownerEmulator)
	hasRow := err == nil
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return 0, err
	}
	owner, err := readColumn(ownerEmulator)
	if err != nil {
		return 0, err
	}
	if owner == nil {
		owner = Object{}
	}
	platforms, _ := owner["platform"].(Object)
	if platforms == nil {
		platforms = Object{}
		owner["platform"] = platforms
	}
	brought := 0
	for _, each := range additions {
		settings, _ := platforms[each.platform].(Object)
		if settings == nil {
			settings = Object{}
			platforms[each.platform] = settings
		}
		bioses, _ := settings["bioses"].([]any)
		named := false
		for _, item := range bioses {
			if bios, ok := item.(Object); ok && bios["fileName"] == each.bios["fileName"] {
				named = true
			}
		}
		if !named {
			delete(each.bios, "shared")
			settings["bioses"] = append(bioses, each.bios)
			brought++
		}
	}

	now := db.Millis(time.Now())
	if brought > 0 {
		if hasRow {
			_, err = transaction.ExecContext(ctx, `UPDATE user_preferences SET emulator = ?, updated_at = ? WHERE user_id = ?`,
				column(owner), now, libraryOwnerID)
		} else {
			_, err = transaction.ExecContext(ctx, `
				INSERT INTO user_preferences (emulator, input, ui, user_id, created_at, id, status, updated_at)
				VALUES (?, NULL, NULL, ?, ?, ?, ?, ?)`, column(owner), libraryOwnerID, now, ids.New(), db.StatusNormal, now)
		}
		if err != nil {
			return 0, err
		}
	}
	for userID := range changed {
		if _, err := transaction.ExecContext(ctx, `UPDATE user_preferences SET emulator = ?, updated_at = ? WHERE user_id = ?`,
			column(others[userID]), now, userID); err != nil {
			return 0, err
		}
	}
	return brought, transaction.Commit()
}

// normalize puts chosen consoles in the app's usual order and leaves out the ones it doesn't have; null removes them
func (s *Settings) normalize(preference Object) {
	ui := section(preference, "ui")
	if ui == nil {
		return
	}
	value, present := ui["platforms"]
	if !present {
		return
	}
	if value == nil {
		delete(ui, "platforms")
		return
	}
	chosen, ok := value.([]any)
	if !ok {
		return
	}
	sorted := []any{}
	for _, name := range s.platforms {
		if slices.Contains(chosen, any(name)) {
			sorted = append(sorted, name)
		}
	}
	ui["platforms"] = sorted
}

func column(value any) any {
	if value == nil {
		return nil
	}
	return string(Encode(value))
}

// Update saves part of a user's settings over what they have, and is their settings, resolved: updatePreference
func (s *Settings) Update(ctx context.Context, database *sql.DB, userID, libraryOwnerID string, snippet Object) (Object, error) {
	// BIOS files are the server's, kept in the owner's settings and changed only with UpdateBioses
	withoutBioses(snippet)
	return s.update(ctx, database, userID, libraryOwnerID, snippet, "")
}

// withoutBioses leaves BIOS files out of settings being saved
func withoutBioses(snippet Object) {
	for _, value := range section(section(snippet, "emulator"), "platform") {
		if settings, ok := value.(Object); ok {
			delete(settings, "bioses")
		}
	}
}

// UpdateBioses saves a console's BIOS files for the server, in the library owner's settings, among them one just
// uploaded (newFileID). Only files already there, and that one, are kept: a file id from anywhere else is left out
func (s *Settings) UpdateBioses(ctx context.Context, database *sql.DB, libraryOwnerID, platform string, bioses []any, newFileID string) error {
	snippet := Object{"emulator": Object{"platform": Object{platform: Object{"bioses": bioses}}}}
	_, err := s.update(ctx, database, libraryOwnerID, libraryOwnerID, snippet, newFileID)
	return err
}

func (s *Settings) update(ctx context.Context, database *sql.DB, userID, libraryOwnerID string, snippet Object, newFileID string) (Object, error) {
	withoutSharedBioses(snippet)
	s.withoutUnknownPlatforms(snippet)
	s.withKnownEmulatorSettings(snippet)
	// Read, merged and saved in one transaction, so two saves at once (a BIOS file uploaded while a shader is chosen in
	// another tab) each merge over the other's rather than over the same settings
	transaction, err := database.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer transaction.Rollback()
	existing, err := scanRow(transaction.QueryRowContext(ctx,
		`SELECT emulator, input, ui FROM user_preferences WHERE user_id = ? LIMIT 1`, userID))
	if errors.Is(err, sql.ErrNoRows) {
		existing, err = nil, nil
	}
	if err != nil {
		return nil, err
	}
	var stored Object
	if existing != nil {
		stored = existing.emulator
	}
	withOnlyOwnBioses(snippet, stored, newFileID)
	now := db.Millis(time.Now())
	var saved *row
	if existing != nil {
		changed := Object{}
		current := map[string]Object{"emulator": existing.emulator, "input": existing.input, "ui": existing.ui}
		for _, key := range []string{"emulator", "input", "ui"} {
			if !truthy(snippet[key]) {
				continue
			}
			part, _ := snippet[key].(Object)
			changed[key] = Merge(current[key], part)
		}
		s.normalize(changed)
		set, arguments := "user_id = ?, updated_at = ?", []any{userID, now}
		for _, key := range []string{"emulator", "input", "ui"} {
			if value, ok := changed[key]; ok {
				set += ", " + key + " = ?"
				arguments = append(arguments, column(value))
			}
		}
		arguments = append(arguments, userID)
		saved, err = scanRow(transaction.QueryRowContext(ctx,
			`UPDATE user_preferences SET `+set+` WHERE user_id = ? RETURNING emulator, input, ui`, arguments...))
	} else {
		inserted := maps.Clone(snippet)
		if ui := section(snippet, "ui"); ui != nil {
			inserted["ui"] = maps.Clone(ui)
		}
		s.normalize(inserted)
		saved, err = scanRow(transaction.QueryRowContext(ctx, `
			INSERT INTO user_preferences (emulator, input, ui, user_id, created_at, id, status, updated_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING emulator, input, ui`,
			column(inserted["emulator"]), column(inserted["input"]), column(inserted["ui"]), userID, now, ids.New(),
			db.StatusNormal, now))
	}
	if err == nil {
		err = transaction.Commit()
	}
	if err != nil {
		return nil, err
	}
	resolved, err := s.withLibraryPlatforms(ctx, database, s.Resolve(saved.object()), chosenPlatforms(saved), libraryOwnerID)
	if err != nil {
		return nil, err
	}
	return withLibraryBioses(ctx, database, resolved, userID, libraryOwnerID)
}
