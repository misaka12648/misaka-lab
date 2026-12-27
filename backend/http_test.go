package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"gorm.io/gorm"
)

func TestGalaxiesListSeedInOrder(t *testing.T) {
	db := openTestCatalog(t, filepath.Join(t.TempDir(), "catalog.db"))
	seed, err := os.ReadFile("catalog.json")
	if err != nil {
		t.Fatal(err)
	}
	want := decodeJSON[[]any](t, seed)
	got := decodeJSON[[]any](t, get(t, newRouter(db), "/api/galaxies", http.StatusOK))
	if len(got) != 4 || !reflect.DeepEqual(got, want) {
		t.Fatalf("GET /api/galaxies: got %v, want %v", got, want)
	}
}

func TestSearchIndex(t *testing.T) {
	router := newRouter(openTestCatalog(t, filepath.Join(t.TempDir(), "catalog.db")))
	index := decodeJSON[map[string]string](t, get(t, router, "/api/search-index", http.StatusOK))
	groups := decodeJSON[[]Galaxy](t, get(t, router, "/api/galaxies", http.StatusOK))
	if len(index) != 24 {
		t.Fatalf("索引共 %d 篇", len(index))
	}
	for _, group := range groups {
		for _, post := range group.Planets {
			body, err := posts.ReadFile("posts/" + post.ID + ".md")
			if err != nil || index[post.ID] != string(body) {
				t.Errorf("索引与正文不符 %s: %v", post.ID, err)
			}
		}
	}
}

func TestAllPlanetDetails(t *testing.T) {
	router := newRouter(openTestCatalog(t, filepath.Join(t.TempDir(), "catalog.db")))
	galaxies := decodeJSON[[]Galaxy](t, get(t, router, "/api/galaxies", http.StatusOK))
	ids := make(map[string]bool)
	for _, galaxy := range galaxies {
		if len(galaxy.Planets) != 6 {
			t.Errorf("galaxy %s: got %d planets, want 6", galaxy.ID, len(galaxy.Planets))
		}
		for _, planet := range galaxy.Planets {
			if ids[planet.ID] {
				t.Errorf("duplicate planet ID: %s", planet.ID)
			}
			ids[planet.ID] = true
			t.Run(planet.ID, func(t *testing.T) {
				body, err := os.ReadFile(filepath.Join("posts", planet.ID+".md"))
				if err != nil || !strings.Contains(string(body), "\n## ") {
					t.Fatalf("缺少正文或小节 %s: %v", planet.ID, err)
				}
				want := map[string]any{
					"id": planet.ID, "name": planet.Name, "title": planet.Title,
					"galaxy": galaxy.ID, "body": string(body),
				}
				got := decodeJSON[map[string]any](t, get(t, router, "/api/planets/"+planet.ID, http.StatusOK))
				if !reflect.DeepEqual(got, want) {
					t.Fatalf("details: got %v, want %v", got, want)
				}
			})
		}
	}
	if len(ids) != 24 {
		t.Fatalf("got %d planet IDs, want 24", len(ids))
	}
}

func TestAPINotFound(t *testing.T) {
	router := newRouter(openTestCatalog(t, filepath.Join(t.TempDir(), "catalog.db")))
	for _, test := range []struct{ path, message string }{
		{"/api/planets/missing", "没有找到这颗行星"},
		{"/api/planets/MEMORY-1", "没有找到这颗行星"},
		{"/api/missing", "没有找到该接口"},
		{"/api", "没有找到该接口"},
	} {
		t.Run(test.path, func(t *testing.T) {
			got := decodeJSON[map[string]string](t, get(t, router, test.path, http.StatusNotFound))
			want := map[string]string{"message": test.message}
			if !reflect.DeepEqual(got, want) {
				t.Fatalf("error: got %v, want %v", got, want)
			}
		})
	}
}

func TestCatalogPersistsAcrossReopen(t *testing.T) {
	path := filepath.Join(t.TempDir(), "catalog.db")
	db := openTestCatalog(t, path)
	const title = "重新启动后仍可读取"
	result := db.Model(&Planet{}).Where("id = ?", "memory-1").Update("title", title)
	if result.Error != nil || result.RowsAffected != 1 {
		t.Fatalf("update seeded planet: rows=%d err=%v", result.RowsAffected, result.Error)
	}
	closeTestCatalog(t, db)

	router := newRouter(openTestCatalog(t, path))
	got := decodeJSON[Planet](t, get(t, router, "/api/planets/memory-1", http.StatusOK))
	if got.Title != title {
		t.Fatalf("title after reopening: got %q, want %q", got.Title, title)
	}
}

func TestPreviewCache(t *testing.T) {
	dist := t.TempDir()
	t.Setenv("LAB_DIST", dist)
	router := newRouter(openTestCatalog(t, ":memory:"))
	for file, policy := range map[string]string{
		"index.html": "no-cache", "posts/local-1/index.html": "no-cache",
		"feed.xml": "no-cache", "sitemap.xml": "no-cache",
		"assets/index-abcdefgh.js": "public, max-age=31536000",
		"sky/earth.webp":           "public, max-age=86400",
	} {
		name := filepath.Join(dist, file)
		if err := os.MkdirAll(filepath.Dir(name), 0700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(name, []byte("内容"), 0600); err != nil {
			t.Fatal(err)
		}
		path := "/" + strings.TrimSuffix(file, "index.html")
		req := httptest.NewRequest(http.MethodGet, path, nil)
		first := httptest.NewRecorder()
		router.ServeHTTP(first, req)
		if first.Code != 200 || first.Header().Get("Cache-Control") != policy {
			t.Errorf("%s: %d %v", path, first.Code, first.Header())
		}
		req = httptest.NewRequest(http.MethodGet, path, nil)
		req.Header.Set("If-Modified-Since", first.Header().Get("Last-Modified"))
		again := httptest.NewRecorder()
		router.ServeHTTP(again, req)
		if again.Code != http.StatusNotModified || again.Body.Len() != 0 {
			t.Errorf("%s 未复用缓存，状态码 %d", path, again.Code)
		}
	}
}

func TestLocalPreviewOrigin(t *testing.T) {
	dist := t.TempDir()
	t.Setenv("LAB_DIST", dist)
	t.Setenv("ADDR", "127.0.0.1:4174")
	const original = "http://127.0.0.1:4173/"
	const alternate = "http://127.0.0.1:4174/"
	for name, value := range map[string]string{
		"index.html":  `<link rel="canonical" href="` + original + `"><p>` + original + `</p>`,
		"feed.xml":    `<link>` + original + `</link><link>https://example.test/</link>`,
		"sitemap.xml": `<loc>` + original + `</loc>`,
		"robots.txt":  "Sitemap: " + original + "sitemap.xml",
	} {
		if err := os.WriteFile(filepath.Join(dist, name), []byte(value), 0600); err != nil {
			t.Fatal(err)
		}
	}
	router := newRouter(openTestCatalog(t, ":memory:"))
	for _, path := range []string{"/", "/feed.xml", "/sitemap.xml", "/robots.txt"} {
		body := string(get(t, router, path, http.StatusOK))
		if !strings.Contains(body, alternate) || (path == "/" && !strings.Contains(body, "<p>"+original+"</p>")) || (path == "/feed.xml" && !strings.Contains(body, "https://example.test/")) {
			t.Errorf("%s: %s", path, body)
		}
	}
}

func TestPreviewRoutes(t *testing.T) {
	dist := t.TempDir()
	t.Setenv("LAB_DIST", dist)
	if err := os.WriteFile(filepath.Join(dist, "index.html"), []byte("星图"), 0600); err != nil {
		t.Fatal(err)
	}
	dir := filepath.Join(dist, "sky-map", "memory")
	if err := os.MkdirAll(dir, 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "index.html"), []byte("长期记忆"), 0600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dist, "404.html"), []byte("页面不存在"), 0600); err != nil {
		t.Fatal(err)
	}
	router := newRouter(openTestCatalog(t, ":memory:"))
	for _, path := range []string{"/sky-map/memory", "/sky-map/memory/"} {
		if string(get(t, router, path, http.StatusOK)) != "长期记忆" {
			t.Fatal(path)
		}
	}
	if string(get(t, router, "/", http.StatusOK)) != "星图" {
		t.Fatal("首页异常")
	}
	for _, path := range []string{"/sky-map/missing", "/posts/missing/", "/sky-map/", "/old-link"} {
		if string(get(t, router, path, http.StatusNotFound)) != "页面不存在" {
			t.Fatal(path)
		}
	}
	decodeJSON[map[string]string](t, get(t, router, "/api/missing", http.StatusNotFound))
}

func openTestCatalog(t *testing.T, path string) *gorm.DB {
	t.Helper()
	db, err := openCatalog(path)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { closeTestCatalog(t, db) })
	return db
}

func closeTestCatalog(t *testing.T, db *gorm.DB) {
	t.Helper()
	sqlDB, err := db.DB()
	if err != nil {
		t.Fatal(err)
	}
	if err := sqlDB.Close(); err != nil {
		t.Fatal(err)
	}
}

func get(t *testing.T, handler http.Handler, path string, status int) []byte {
	t.Helper()
	response := httptest.NewRecorder()
	handler.ServeHTTP(response, httptest.NewRequest(http.MethodGet, path, nil))
	if response.Code != status {
		t.Fatalf("GET %s: got HTTP %d, want %d: %s", path, response.Code, status, response.Body.String())
	}
	return response.Body.Bytes()
}

func decodeJSON[T any](t *testing.T, payload []byte) T {
	t.Helper()
	var value T
	if err := json.Unmarshal(payload, &value); err != nil {
		t.Fatalf("decode %q: %v", payload, err)
	}
	return value
}
