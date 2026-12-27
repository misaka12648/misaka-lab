package main

import (
	"cmp"
	"log/slog"
	"net"
	"net/http"
	"os"
	"time"
)

func main() {
	if err := run(); err != nil {
		slog.Error("服务启动或运行失败", "error", err)
		os.Exit(1)
	}
}

func run() error {
	if err := checkPreview(os.Getenv("LAB_DIST")); err != nil {
		return err
	}
	addr := cmp.Or(os.Getenv("ADDR"), "127.0.0.1:8080")
	dbPath := cmp.Or(os.Getenv("DB_PATH"), "catalog.db")
	db, err := openCatalog(dbPath)
	if err != nil {
		return err
	}
	sqlDB, err := db.DB()
	if err != nil {
		return err
	}
	defer sqlDB.Close()

	listener, err := net.Listen("tcp", addr)
	if err != nil {
		return err
	}
	server := &http.Server{
		Handler:           newRouter(db),
		ReadHeaderTimeout: 5 * time.Second,
		IdleTimeout:       time.Minute,
	}
	slog.Info("接口服务已启动", "addr", listener.Addr())
	return server.Serve(listener)
}
