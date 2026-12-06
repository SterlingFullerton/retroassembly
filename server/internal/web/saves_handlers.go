package web

import (
	"encoding/json"
	"net/http"
	"time"

	"retroassembly/server/internal/failure"
	"retroassembly/server/internal/library"
)

// GET /api/v1/states: a game's saves of one type
func (s *Server) listStates(w http.ResponseWriter, r *http.Request, scope library.Scope) {
	query := r.URL.Query()
	var check validation
	romValue, romPresent := field(query, "rom")
	rom := check.String("rom", romValue, romPresent, 0)
	typeValue, typePresent := field(query, "type")
	stateType := check.Enum("type", typeValue, typePresent, "manual", "auto")
	if check.Failed(w) {
		return
	}
	states, err := library.GetStates(r.Context(), scope, library.StatesQuery{Rom: rom, Type: stateType})
	if err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, states)
}

// GET /api/v1/roms/{id}/states: a game's saves, manual ones unless asked for automatic ones
func (s *Server) listRomStates(w http.ResponseWriter, r *http.Request, scope library.Scope) {
	query := r.URL.Query()
	stateType := "manual"
	var check validation
	if value, present := field(query, "type"); present {
		stateType = check.Enum("type", value, present, "auto", "manual")
	}
	if check.Failed(w) {
		return
	}
	states, err := library.GetStates(r.Context(), scope, library.StatesQuery{Rom: r.PathValue("id"), Type: stateType})
	if err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, states)
}

// The largest picture a save state may have: a screenshot is far smaller
const maxThumbnailSize = 8 << 20

// knownCore tells whether a save is of an emulator the app runs, answering 400 when it isn't. Its name is part of how
// saves are told apart, so any other would only be a way to keep files the app never reads
func (s *Server) knownCore(w http.ResponseWriter, core string) bool {
	if !s.cores[core] {
		writeMessage(w, http.StatusBadRequest, "Unknown core")
		return false
	}
	return true
}

// The most emulator options kept with a save, and the longest a name or value of one may be: far more than any
// emulator's options that decide its machine
const (
	maxSavedCoreOptions      = 32
	maxSavedCoreOptionLength = 128
)

// readCoreOptions is the emulator options sent with a save, a JSON object of names to values, or nil when it's
// anything else
func readCoreOptions(value any) map[string]string {
	text, ok := value.(string)
	if !ok || len(text) > maxSavedCoreOptions*maxSavedCoreOptionLength*3 {
		return nil
	}
	var options map[string]string
	if json.Unmarshal([]byte(text), &options) != nil || len(options) == 0 || len(options) > maxSavedCoreOptions {
		return nil
	}
	for name, option := range options {
		if name == "" || len(name) > maxSavedCoreOptionLength || len(option) > maxSavedCoreOptionLength {
			return nil
		}
	}
	return options
}

func (s *Server) createState(w http.ResponseWriter, r *http.Request, scope library.Scope) {
	if !parseFormHolding(w, r, fileBodyLimit, saveFormMemory) {
		return
	}
	values := r.PostForm
	var check validation
	input := library.NewState{}
	if value, present := field(values, "clientId"); present {
		clientID, _ := check.OptionalString("clientId", value, present, 1, 64)
		input.ClientID = &clientID
	}
	coreValue, corePresent := field(values, "core")
	input.Core = check.String("core", coreValue, corePresent, 0)
	// Kept when they can be read; a save is never refused over them
	if value, present := field(values, "coreOptions"); present {
		input.CoreOptions = readCoreOptions(value)
	}
	discValue, discPresent := field(values, "disc")
	if disc, ok := check.OptionalInt("disc", discValue, discPresent, 1); ok {
		input.Disc = &disc
	}
	romValue, romPresent := field(values, "rom")
	input.Rom = check.String("rom", romValue, romPresent, 0)
	agoValue, agoPresent := field(values, "savedAgo")
	if ago, ok := check.OptionalInt("savedAgo", agoValue, agoPresent, 0); ok {
		input.SavedAgo = time.Duration(ago) * time.Millisecond
	}
	stateUpload, thumbnailUpload := formFile(r, "state"), formFile(r, "thumbnail")
	check.File("state", stateUpload, values, "Blob")
	check.File("thumbnail", thumbnailUpload, values, "Blob")
	typeValue, typePresent := field(values, "type")
	input.Type = check.Enum("type", typeValue, typePresent, "auto", "manual")
	if check.Failed(w) || !s.knownCore(w, input.Core) {
		return
	}
	// A save state's picture is a small screenshot
	if thumbnailUpload.Size > maxThumbnailSize {
		writeMessage(w, http.StatusRequestEntityTooLarge, "Request body too large")
		return
	}
	if err := library.CheckSavesQuota(r.Context(), &scope, s.config.SavesQuota, stateUpload.Size+thumbnailUpload.Size); err != nil {
		writeError(w, err)
		return
	}
	// Read from where the form put them as they're stored, rather than held in memory
	stateFile, err := stateUpload.Open()
	if err != nil {
		writeError(w, err)
		return
	}
	defer stateFile.Close()
	thumbnailFile, err := thumbnailUpload.Open()
	if err != nil {
		writeError(w, err)
		return
	}
	defer thumbnailFile.Close()
	input.State, input.Thumbnail = stateFile, thumbnailFile
	state, err := library.CreateState(r.Context(), scope, input)
	if err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, state)
}

func (s *Server) deleteState(w http.ResponseWriter, r *http.Request, scope library.Scope) {
	if err := library.DeleteState(r.Context(), scope, r.PathValue("id")); err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, nil)
}

func (s *Server) listGameSaves(w http.ResponseWriter, r *http.Request, scope library.Scope) {
	query := r.URL.Query()
	var check validation
	coreValue, corePresent := field(query, "core")
	core := check.String("core", coreValue, corePresent, 0)
	romValue, romPresent := field(query, "rom")
	rom := check.String("rom", romValue, romPresent, 0)
	if check.Failed(w) {
		return
	}
	saves, err := library.ListGameSaves(r.Context(), scope, core, rom)
	if err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, saves)
}

func (s *Server) createGameSave(w http.ResponseWriter, r *http.Request, scope library.Scope) {
	if !parseFormHolding(w, r, fileBodyLimit, saveFormMemory) {
		return
	}
	values := r.PostForm
	var check validation
	input := library.NewGameSave{}
	if value, present := field(values, "clientId"); present {
		clientID, _ := check.OptionalString("clientId", value, present, 1, 64)
		input.ClientID = &clientID
	}
	coreValue, corePresent := field(values, "core")
	input.Core = check.String("core", coreValue, corePresent, 0)
	upload := formFile(r, "file")
	check.File("file", upload, values, "Blob")
	if value, present := field(values, "fileType"); present {
		fileType, _ := check.OptionalString("fileType", value, present, 0, 8)
		if !library.ValidFileType(fileType) {
			writeError(w, failure.New(http.StatusBadRequest, "fileType must be lower-case letters and digits"))
			return
		}
		input.FileType = &fileType
	}
	romValue, romPresent := field(values, "rom")
	input.Rom = check.String("rom", romValue, romPresent, 0)
	agoValue, agoPresent := field(values, "savedAgo")
	if ago, ok := check.OptionalInt("savedAgo", agoValue, agoPresent, 0); ok {
		input.SavedAgo = time.Duration(ago) * time.Millisecond
	}
	if check.Failed(w) || !s.knownCore(w, input.Core) {
		return
	}
	if err := library.CheckSavesQuota(r.Context(), &scope, s.config.SavesQuota, upload.Size); err != nil {
		writeError(w, err)
		return
	}
	content, err := upload.Open()
	if err != nil {
		writeError(w, err)
		return
	}
	defer content.Close()
	input.Content = content
	saved, err := library.CreateGameSave(r.Context(), scope, input)
	if err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, saved)
}

func (s *Server) restoreGameSave(w http.ResponseWriter, r *http.Request, scope library.Scope) {
	restored, err := library.RestoreGameSave(r.Context(), scope, r.PathValue("id"))
	if err != nil {
		writeError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, restored)
}
