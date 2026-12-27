package main

import (
	"crypto/sha256"
	"encoding/base64"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestPreviewIgnoresOldFiles(t *testing.T) {
	root := t.TempDir()
	t.Setenv("LAB_DIST", root)
	t.Setenv("ADDR", "127.0.0.1:4174")
	original := previewManifest
	t.Cleanup(func() { previewManifest = original })
	body := []byte("当前首页")
	previewManifest = base64.StdEncoding.EncodeToString([]byte(fmt.Sprintf(`{"index.html":"%x"}`, sha256.Sum256(body))))
	for _, name := range []string{"index.html", "assets/old.js", "posts/old/index.html"} {
		file := filepath.Join(root, name)
		if err := os.MkdirAll(filepath.Dir(file), 0700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(file, body, 0600); err != nil {
			t.Fatal(err)
		}
	}
	if err := checkPreview(root); err != nil {
		t.Fatal(err)
	}
	router := newRouter(openTestCatalog(t, ":memory:"))
	get(t, router, "/", http.StatusOK)
	for _, path := range []string{"/assets/old.js", "/posts/old/", "/posts/old"} {
		get(t, router, path, http.StatusNotFound)
	}
}

func TestPreviewFiles(t *testing.T) {
	original := previewManifest
	t.Cleanup(func() { previewManifest = original })
	previewManifest = ""
	if err := checkPreview(""); err != nil {
		t.Fatal(err)
	}
	root := t.TempDir()
	previewManifest = "invalid"
	if checkPreview(root) == nil {
		t.Fatal("错误清单未拦截")
	}
	body := []byte("御坂实验室")
	previewManifest = base64.StdEncoding.EncodeToString([]byte(fmt.Sprintf(`{"index.html":"%x"}`, sha256.Sum256(body))))
	if checkPreview("") == nil {
		t.Fatal("缺少目录未拦截")
	}
	for _, content := range [][]byte{nil, []byte("旧版本"), body} {
		if content != nil {
			if err := os.WriteFile(filepath.Join(root, "index.html"), content, 0600); err != nil {
				t.Fatal(err)
			}
		}
		err := checkPreview(root)
		if string(content) == string(body) {
			if err != nil {
				t.Fatal(err)
			}
		} else if err == nil || !strings.Contains(err.Error(), "index.html") {
			t.Fatalf("未定位异常文件 %v", err)
		}
	}
}
