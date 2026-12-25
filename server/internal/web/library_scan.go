package web

import (
	"context"
	"crypto/md5"
	"database/sql"
	"encoding/hex"
	"errors"
	"io"
	"io/fs"
	"log"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"retroassembly/server/internal/auth"
	"retroassembly/server/internal/db"
	"retroassembly/server/internal/failure"
	"retroassembly/server/internal/files"
	"retroassembly/server/internal/library"
	"retroassembly/server/internal/preference"
)

// Adding the games already in a folder on the server (LIBRARY_DIR) where they are: each game the library doesn't have
// yet is looked up in the game info database, as an upload is, and added as the library owner's, with its file id
// "library/<its path in the folder>". The folder is only ever read: nothing in it is moved, renamed or deleted, and a
// game deleted from the library is only taken out of it, and left out of later scans. Run when the server starts, and
// when an admin asks

// The most files of each kind a scan's report lists: the counts are of them all
const scanListed = 200

// Files larger than this are looked up by name alone: reading a whole disc for its MD5 would hold a scan up for long
const scanHashLimit = 256 << 20

// ScanItem is one file a scan found, by its path in the folder
type ScanItem struct {
	Path     string `json:"path"`
	Platform string `json:"platform,omitempty"`
	// Why it wasn't added, for a file that wasn't
	Reason string `json:"reason,omitempty"`
}

// ScanReport is what a scan did. The lists hold the first of each kind (scanListed); the counts are of them all
type ScanReport struct {
	Added        []ScanItem `json:"added"`
	AddedCount   int        `json:"addedCount"`
	Bioses       []ScanItem `json:"bioses"`
	BiosCount    int        `json:"biosCount"`
	Error        string     `json:"error,omitempty"`
	FinishedAt   *JSTime    `json:"finishedAt,omitempty"`
	Known        int        `json:"known"`
	Missing      []ScanItem `json:"missing"`
	MissingCount int        `json:"missingCount"`
	Skipped      []ScanItem `json:"skipped"`
	SkippedCount int        `json:"skippedCount"`
	StartedAt    JSTime     `json:"startedAt"`
}

func (r *ScanReport) add(list *[]ScanItem, count *int, item ScanItem) {
	*count++
	if len(*list) < scanListed {
		*list = append(*list, item)
	}
}

// JSTime is a time as the API writes one
type JSTime = auth.JSTime

// libraryScan is the scan running, if one is, and the last one's report
type libraryScan struct {
	mutex   sync.Mutex
	running bool
	last    *ScanReport
}

var errScanRunning = failure.New(http.StatusConflict, "A scan is already running")

var errNoLibraryFolder = errors.New("LIBRARY_DIR isn't set")

// ScanLibrary adds the games and BIOS files in the games folder on the server that the library doesn't have yet, and
// answers what it did. Only one runs at a time: another asked for meanwhile is refused with errScanRunning
func (s *Server) ScanLibrary(ctx context.Context) (*ScanReport, error) {
	s.scan.mutex.Lock()
	if s.scan.running {
		s.scan.mutex.Unlock()
		return nil, errScanRunning
	}
	s.scan.running = true
	report := &ScanReport{StartedAt: JSTime(time.Now())}
	s.scan.last = report
	s.scan.mutex.Unlock()

	err := s.scanLibrary(ctx, report)
	finished := JSTime(time.Now())
	s.scan.mutex.Lock()
	report.FinishedAt = &finished
	if err != nil {
		report.Error = err.Error()
	}
	s.scan.running = false
	s.scan.mutex.Unlock()
	return report, err
}

// scanStatus is whether a scan is running, and the last one's report, as the admins' page shows them
func (s *Server) scanStatus() (running bool, last *ScanReport) {
	s.scan.mutex.Lock()
	defer s.scan.mutex.Unlock()
	if s.scan.last == nil {
		return s.scan.running, nil
	}
	copied := *s.scan.last
	return s.scan.running, &copied
}

func (s *Server) scanLibrary(ctx context.Context, report *ScanReport) error {
	folder := s.config.Directories.Library
	if folder == "" {
		return errNoLibraryFolder
	}
	if info, err := os.Stat(folder); err != nil || !info.IsDir() {
		return errors.New("the games folder on the server can't be read: " + folder)
	}
	// The app's own files, such as uploads stored under their digests, would be added again as games
	if setting, _ := s.config.Directories.LibraryOverlap(); setting != "" {
		return errors.New("LIBRARY_DIR overlaps " + setting + ". Use a separate folder.")
	}
	ownerID, err := auth.AdminID(ctx, s.database)
	if err != nil {
		return err
	}
	if ownerID == "" {
		return errors.New("the library has no owner yet: create the first account first")
	}
	scope := library.Scope{
		Database:       s.database,
		Language:       "en",
		LibraryOwnerID: ownerID,
		Messages:       s.languages.T,
		MaxAutoStates:  s.config.MaxAutoStatesPerRom,
		Storage:        files.Storage{Path: s.config.FilePath},
		User:           &auth.User{ID: ownerID, Role: auth.RoleAdmin},
	}

	// The folder's files the library has had, in use or deleted: a deleted one stays out
	known := map[string]int{}
	rows, err := s.database.QueryContext(ctx,
		`SELECT file_id, status FROM roms WHERE user_id = ? AND file_id LIKE 'library/%'`, ownerID)
	if err != nil {
		return err
	}
	for rows.Next() {
		var (
			fileID string
			status int
		)
		if err := rows.Scan(&fileID, &status); err != nil {
			rows.Close()
			return err
		}
		if known[fileID] != db.StatusNormal {
			known[fileID] = status
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}

	// A game in the folder whose file is gone, such as with the folder's disk away: kept, and said so
	for fileID, status := range known {
		if status != db.StatusNormal {
			continue
		}
		if filePath, ok := s.config.FilePath(fileID); !ok || !files.Exists(filePath) {
			report.add(&report.Missing, &report.MissingCount, ScanItem{Path: strings.TrimPrefix(fileID, "library/")})
		}
	}

	return filepath.WalkDir(folder, func(filePath string, entry fs.DirEntry, err error) error {
		if ctxErr := ctx.Err(); ctxErr != nil {
			return ctxErr
		}
		if err != nil {
			// A folder that can't be read is passed over, not the whole scan
			if entry != nil && entry.IsDir() && filePath != folder {
				log.Printf("library scan: can't read %s: %v", filePath, err)
				return fs.SkipDir
			}
			return err
		}
		name := entry.Name()
		// Hidden files and folders, such as .DS_Store or a sync tool's, are never games
		if strings.HasPrefix(name, ".") && filePath != folder {
			if entry.IsDir() {
				return fs.SkipDir
			}
			return nil
		}
		if entry.IsDir() || !entry.Type().IsRegular() {
			return nil
		}
		relative, err := filepath.Rel(folder, filePath)
		if err != nil {
			return nil
		}
		relative = filepath.ToSlash(relative)
		fileID := "library/" + relative
		// A name the app's file ids can't hold, such as one with a backslash
		if _, ok := files.KindOf(fileID); !ok || path.Clean(fileID) != fileID {
			report.add(&report.Skipped, &report.SkippedCount, ScanItem{Path: relative, Reason: "name"})
			return nil
		}
		s.scanFile(ctx, scope, report, known, filePath, relative, fileID)
		return nil
	})
}

// scanFile adds one file of the folder, if it's a game or BIOS file the library doesn't have yet
func (s *Server) scanFile(ctx context.Context, scope library.Scope, report *ScanReport, known map[string]int, filePath, relative, fileID string) {
	if _, ok := known[fileID]; ok {
		report.Known++
		return
	}
	found := library.ScanFile(relative, s.knownPlatform, s.fileExtensions)
	if found.Platform == "" {
		// Files of no console, such as a folder's pictures or notes, are many and not worth listing one by one
		if isGameExtension(s.fileExtensions, relative) {
			report.add(&report.Skipped, &report.SkippedCount, ScanItem{Path: relative, Reason: "console"})
		}
		return
	}
	if found.Bios {
		s.scanBios(ctx, scope, report, found.Platform, relative, fileID)
		return
	}
	extension := strings.ToLower(files.Extension(relative))
	supported := false
	for _, each := range s.fileExtensions[found.Platform] {
		supported = supported || each == extension
	}
	if !supported {
		return
	}
	item := ScanItem{Path: relative, Platform: found.Platform}
	fileName := path.Base(relative)
	// A game the library has already, uploaded or from another folder, under its name on that console: left as it is
	var existing string
	err := s.database.QueryRowContext(ctx,
		`SELECT id FROM roms WHERE user_id = ? AND platform = ? AND status = ? AND file_name = ? LIMIT 1`,
		scope.LibraryOwnerID, found.Platform, db.StatusNormal, fileName).Scan(&existing)
	if err == nil {
		item.Reason = "duplicate"
		report.add(&report.Skipped, &report.SkippedCount, item)
		return
	}
	if !errors.Is(err, sql.ErrNoRows) {
		item.Reason = err.Error()
		report.add(&report.Skipped, &report.SkippedCount, item)
		return
	}
	if limit := s.config.MaxRomCount; limit != 0 {
		count, err := library.CountRoms(ctx, scope)
		if err == nil && count+1 > int64(limit) {
			item.Reason = "limit"
			report.add(&report.Skipped, &report.SkippedCount, item)
			return
		}
	}
	md5, hasMD5 := fileMD5(filePath)
	discGroup, discNumber := library.DiscFields(s.multiDisc, found.Platform, fileName)
	fields := []library.RomField{
		{Column: "disc_group", Value: discGroup}, {Column: "disc_number", Value: discNumber},
		{Column: "file_id", Value: fileID}, {Column: "file_name", Value: fileName},
	}
	fields = append(fields, s.gameFields(fileName, md5, hasMD5, found.Platform)...)
	fields = append(fields, library.RomField{Column: "platform", Value: found.Platform},
		library.RomField{Column: "user_id", Value: scope.LibraryOwnerID})
	rom, _, err := library.SaveUploadedRom(ctx, scope, found.Platform, fileName, fields)
	// Its console shows at once, for a console's first game
	s.preference.ForgetLibraryPlatforms(scope.LibraryOwnerID)
	if err != nil {
		item.Reason = err.Error()
		report.add(&report.Skipped, &report.SkippedCount, item)
		return
	}
	known[fileID] = db.StatusNormal
	// A disc of a game may stand for it now, so its saves and history follow, as for an upload
	if group := rom.Get("discGroup"); group != nil {
		merge := library.DiscGroup{UserID: scope.LibraryOwnerID, Platform: found.Platform, Group: group}
		if err := library.MergeDiscGroup(ctx, s.database, merge); err != nil {
			log.Printf("library scan: grouping the discs of %s: %v", relative, err)
		}
	}
	report.add(&report.Added, &report.AddedCount, item)
}

// scanBios adds a BIOS file of the folder to the library owner's for its console, which players sharing the library
// use too, unless the owner has one of that name already
func (s *Server) scanBios(ctx context.Context, scope library.Scope, report *ScanReport, platform, relative, fileID string) {
	resolved, err := s.preference.Get(ctx, s.database, scope.LibraryOwnerID, scope.LibraryOwnerID)
	if err != nil {
		return
	}
	emulator, _ := resolved["emulator"].(preference.Object)
	platforms, _ := emulator["platform"].(preference.Object)
	settings, _ := platforms[platform].(preference.Object)
	bioses, _ := settings["bioses"].([]any)
	fileName := path.Base(relative)
	for _, item := range bioses {
		if bios, ok := item.(preference.Object); ok && (bios["fileName"] == fileName || bios["fileId"] == fileID) {
			return
		}
	}
	bioses = append(bioses, preference.Object{"fileId": fileID, "fileName": fileName})
	if err := s.preference.UpdateBioses(ctx, s.database, scope.LibraryOwnerID, platform, bioses, fileID); err != nil {
		log.Printf("library scan: adding the BIOS file %s: %v", relative, err)
		return
	}
	report.add(&report.Bioses, &report.BiosCount, ScanItem{Path: relative, Platform: platform})
}

// isGameExtension tells whether any console's games have a file's extension
func isGameExtension(extensions map[string][]string, name string) bool {
	extension := strings.ToLower(path.Ext(name))
	for _, each := range extensions {
		for _, candidate := range each {
			if candidate == extension {
				return true
			}
		}
	}
	return false
}

// fileMD5 is a file's MD5, for the game info database, or false for one too large to read for it or that can't be read
func fileMD5(filePath string) (string, bool) {
	file, err := os.Open(filePath)
	if err != nil {
		return "", false
	}
	defer file.Close()
	if info, err := file.Stat(); err != nil || info.Size() > scanHashLimit {
		return "", false
	}
	hash := md5.New()
	if _, err := io.Copy(hash, file); err != nil {
		return "", false
	}
	return hex.EncodeToString(hash.Sum(nil)), true
}

// GET /api/v1/library/scan: whether a scan of the games folder on the server is running, and the last one's report.
// Only for admins
func (s *Server) libraryScanStatus(w http.ResponseWriter, _ *http.Request, scope library.Scope) {
	if !scope.User.IsAdmin() {
		writeError(w, failure.Forbidden)
		return
	}
	running, last := s.scanStatus()
	writeJSON(w, http.StatusOK, map[string]any{
		"folder": s.config.Directories.Library != "", "last": last, "running": running,
	})
}

// POST /api/v1/library/scan: starts a scan of the games folder on the server, in the background. Only for admins
func (s *Server) startLibraryScan(w http.ResponseWriter, _ *http.Request, scope library.Scope) {
	if !scope.User.IsAdmin() {
		writeError(w, failure.Forbidden)
		return
	}
	if s.config.Directories.Library == "" {
		writeError(w, failure.New(http.StatusUnprocessableEntity, errNoLibraryFolder.Error()))
		return
	}
	if running, _ := s.scanStatus(); running {
		writeError(w, errScanRunning)
		return
	}
	go func() {
		report, err := s.ScanLibrary(context.Background())
		logScan(report, err)
	}()
	writeJSON(w, http.StatusAccepted, map[string]bool{"running": true})
}

// logScan says in the server's log what a scan did
func logScan(report *ScanReport, err error) {
	if err != nil && !errors.Is(err, errNoLibraryFolder) {
		log.Printf("library scan: %v", err)
	}
	if report != nil && report.Error == "" {
		log.Printf("library scan: %d games added, %d BIOS files, %d already in the library, %d skipped, %d missing",
			report.AddedCount, report.BiosCount, report.Known, report.SkippedCount, report.MissingCount)
	}
}

// ScanLibraryAtStart scans the games folder on the server, when there is one, as the server starts
func (s *Server) ScanLibraryAtStart() {
	if s.config.Directories.Library == "" {
		return
	}
	report, err := s.ScanLibrary(context.Background())
	logScan(report, err)
}
