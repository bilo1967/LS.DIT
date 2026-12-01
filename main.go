// LS.DIT starts the portable live-subtitling desktop application.
package main

import (
	"embed"
	"log"

	"github.com/bilo1967/LS.DIT/internal/desktop"
)

// buildNumber is injected by GitHub Actions; local builds display "dev".
var buildNumber = "dev"

//go:embed frontend/*
var frontend embed.FS

// main keeps embedded assets and build metadata beside the Windows resources.
func main() {
	if err := desktop.Run(frontend, buildNumber); err != nil {
		log.Fatal(err)
	}
}
