package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"os"
	"os/signal"
	"syscall"

	"retroassembly/server/internal/config"
	"retroassembly/server/internal/db"
	"retroassembly/server/internal/shared"
	"retroassembly/server/internal/web"
)

// importCommand is the first argument that adds games already on the server (see web.Server.ImportRoms)
const importCommand = "import-roms"

// importRoms adds the games named in `args` to the library, beside a running server: in Docker,
// `docker exec retroassembly retroassembly import-roms --platform psp /app/roms/.import/psp/*.cso`. Each file is
// moved into the games folder as it's added; one that can't be is left, and said so. Fails if any couldn't be added
func importRoms(args []string) error {
	flags := flag.NewFlagSet(importCommand, flag.ContinueOnError)
	platform := flags.String("platform", "", "the console the games are for, as the library names it (psp, nds, ...)")
	flags.Usage = func() {
		fmt.Fprintf(flags.Output(), "Usage: retroassembly %s --platform PLATFORM FILE...\n", importCommand)
		flags.PrintDefaults()
	}
	if err := flags.Parse(args); err != nil {
		return err
	}
	if *platform == "" || flags.NArg() == 0 {
		flags.Usage()
		return errors.New("a platform and at least one file are needed")
	}

	c := config.Load()
	// Games on the NAS are the running server's: this one, with no service, doesn't collect their saves as well
	c.NASGames = config.NASGames{}
	authMode, err := c.AuthMode()
	if err != nil {
		return err
	}
	database, err := db.Open(c.DatabasePath())
	if err != nil {
		return err
	}
	defer database.Close()
	// The running server has brought the database up to date; this checks it is
	if _, err := db.Migrate(database, c.MigrationsDirectory); err != nil {
		return err
	}
	data, err := shared.Load()
	if err != nil {
		return err
	}
	server, err := web.New(c, database, authMode, data)
	if err != nil {
		return err
	}

	// Stopped part way (Ctrl+C), it finishes the game it's adding and stops there
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	added, failed := 0, 0
	err = server.ImportRoms(ctx, *platform, flags.Args(), func(result web.ImportedRom) {
		if result.Err != nil {
			failed++
			fmt.Printf("failed\t%s\t%v\n", result.File, result.Err)
			return
		}
		added++
		fmt.Printf("added\t%s\t%s\n", result.ID, result.File)
	})
	fmt.Printf("%d added, %d failed\n", added, failed)
	if err != nil {
		return err
	}
	if failed > 0 {
		return fmt.Errorf("%d games weren't added", failed)
	}
	return nil
}
