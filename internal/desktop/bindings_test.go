package desktop

import (
	"os"
	"path/filepath"
	"reflect"
	"regexp"
	"testing"
)

func TestFrontendServicePackageMatchesRuntimeBindings(t *testing.T) {
	backend, err := os.ReadFile(filepath.Join("..", "..", "frontend", "backend.js"))
	if err != nil {
		t.Fatal(err)
	}
	match := regexp.MustCompile(`const\s+SERVICE_PACKAGE\s*=\s*["']([^"']+)["']`).FindSubmatch(backend)
	if len(match) != 2 {
		t.Fatal("cannot find the frontend's named-binding package")
	}
	frontendPackage := string(match[1])
	services := []reflect.Type{
		reflect.TypeFor[ConfigService](),
		reflect.TypeFor[VoiceCommandsService](),
		reflect.TypeFor[HotWordsService](),
		reflect.TypeFor[KrokoDiagnosticsService](),
		reflect.TypeFor[LogService](),
		reflect.TypeFor[FrontendDiagnosticsService](),
		reflect.TypeFor[ProjectionService](),
		reflect.TypeFor[InterpreterPreviewService](),
	}
	for _, service := range services {
		if service.PkgPath() != frontendPackage {
			t.Errorf("%s is registered in %q; frontend calls %q", service.Name(), service.PkgPath(), frontendPackage)
		}
	}
}
