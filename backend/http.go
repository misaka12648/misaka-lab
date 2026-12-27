package main

import (
	"embed"
	"io"
	"log/slog"
	"net/http"
	"net/netip"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

//go:embed posts/*.md
var posts embed.FS

type planetDetail struct {
	Planet
	Galaxy string `json:"galaxy"`
	Body   string `json:"body"`
}

func newRouter(db *gorm.DB) *gin.Engine {
	router := gin.New()
	router.Use(gin.Recovery())
	router.GET("/api/galaxies", func(c *gin.Context) {
		var galaxies []Galaxy
		err := db.WithContext(c.Request.Context()).Order("position, id").
			Preload("Planets", func(query *gorm.DB) *gorm.DB {
				return query.Order("position, id")
			}).Find(&galaxies).Error
		if err != nil {
			catalogError(c, err)
			return
		}
		c.JSON(http.StatusOK, galaxies)
	})
	router.GET("/api/search-index", func(c *gin.Context) {
		var ids []string
		if err := db.WithContext(c.Request.Context()).Model(&Planet{}).Pluck("id", &ids).Error; err != nil {
			catalogError(c, err)
			return
		}
		index := make(map[string]string, len(ids))
		for _, id := range ids {
			body, err := posts.ReadFile("posts/" + id + ".md")
			if err != nil {
				catalogError(c, err)
				return
			}
			index[id] = string(body)
		}
		c.JSON(http.StatusOK, index)
	})
	router.GET("/api/planets/:id", func(c *gin.Context) {
		var planet Planet
		result := db.WithContext(c.Request.Context()).Where("id = ?", c.Param("id")).Find(&planet)
		if result.Error != nil {
			catalogError(c, result.Error)
			return
		}
		if result.RowsAffected == 0 {
			c.JSON(http.StatusNotFound, gin.H{"message": "没有找到这颗行星"})
			return
		}
		body, err := posts.ReadFile("posts/" + planet.ID + ".md")
		if err != nil {
			catalogError(c, err)
			return
		}
		c.JSON(http.StatusOK, planetDetail{Planet: planet, Galaxy: planet.GalaxyID, Body: string(body)})
	})
	// 本地预览包只挂载构建目录，线上仍由 Nginx 服务静态文件。
	staticRoot := os.Getenv("LAB_DIST")
	root := http.Dir(staticRoot)
	files := http.FileServer(root)
	preview := previewLinks(os.Getenv("ADDR"))
	manifest, manifestErr := previewFiles()
	available := func(name string) bool {
		if manifestErr != nil || (manifest != nil && manifest[strings.TrimPrefix(name, "/")] == "") {
			return false
		}
		return regularFile(root, name)
	}
	var missing []byte
	if staticRoot != "" && available("/404.html") {
		missing, _ = os.ReadFile(filepath.Join(staticRoot, "404.html"))
	}
	router.NoRoute(func(c *gin.Context) {
		path := c.Request.URL.Path
		if path == "/api" || strings.HasPrefix(path, "/api/") {
			c.JSON(http.StatusNotFound, gin.H{"message": "没有找到该接口"})
			return
		}
		if staticRoot != "" && (c.Request.Method == http.MethodGet || c.Request.Method == http.MethodHead) {
			c.Header("X-Content-Type-Options", "nosniff")
			if strings.HasSuffix(path, "/") || !available(path) {
				dir := strings.TrimSuffix(path, "/") + "/"
				if !available(dir + "index.html") {
					if len(missing) > 0 {
						c.Data(http.StatusNotFound, "text/html; charset=utf-8", missing)
					} else {
						c.String(http.StatusNotFound, "页面不存在")
					}
					return
				}
				c.Request.URL.Path = dir
			}
			// 与部署配置一致，只有带内容指纹的构建资源长期缓存。
			switch {
			case strings.HasPrefix(path, "/assets/"):
				c.Header("Cache-Control", "public, max-age=31536000")
			case strings.HasPrefix(path, "/sky/"):
				c.Header("Cache-Control", "public, max-age=86400")
			default:
				c.Header("Cache-Control", "no-cache")
			}
			if preview != nil && servePreviewLinks(c, root, preview) {
				return
			}
			files.ServeHTTP(c.Writer, c.Request)
		}
	})
	return router
}

// 仅根据本地监听地址调整默认预览链接，不信任请求 Host，也不替换正文示例。
func previewLinks(addr string) *strings.Replacer {
	endpoint, err := netip.ParseAddrPort(addr)
	if err != nil || !endpoint.Addr().IsLoopback() || endpoint.Port() == 0 || addr == "127.0.0.1:4173" {
		return nil
	}
	var pairs []string
	for _, prefix := range []string{`href="`, `content="`, `<link>`, `<guid isPermaLink="true">`, `<loc>`, `Sitemap: `} {
		pairs = append(pairs, prefix+"http://127.0.0.1:4173/", prefix+"http://"+endpoint.String()+"/")
	}
	return strings.NewReplacer(pairs...)
}

func servePreviewLinks(c *gin.Context, root http.Dir, links *strings.Replacer) bool {
	name := c.Request.URL.Path
	if strings.HasSuffix(name, "/") {
		name += "index.html"
	} else if name != "/feed.xml" && name != "/sitemap.xml" && name != "/robots.txt" {
		return false
	}
	f, err := root.Open(name)
	if err != nil {
		return false
	}
	defer f.Close()
	var body strings.Builder
	if _, err := io.Copy(&body, f); err != nil {
		return false
	}
	http.ServeContent(c.Writer, c.Request, name, time.Time{}, strings.NewReader(links.Replace(body.String())))
	return true
}

func regularFile(root http.Dir, path string) bool {
	f, err := root.Open(path)
	if err != nil {
		return false
	}
	defer f.Close()
	info, err := f.Stat()
	return err == nil && info.Mode().IsRegular()
}

func catalogError(c *gin.Context, err error) {
	slog.Error("查询目录失败", "error", err)
	c.JSON(http.StatusInternalServerError, gin.H{"message": "目录暂时不可用"})
}
