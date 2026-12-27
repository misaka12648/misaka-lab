package main

import (
	_ "embed"
	"encoding/json"
	"fmt"

	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	_ "modernc.org/sqlite" // Registers the pure Go database/sql driver named "sqlite".
)

//go:embed catalog.json
var catalogSeed []byte

type Galaxy struct {
	ID       string   `json:"id" gorm:"primaryKey"`
	Name     string   `json:"name" gorm:"not null"`
	Planets  []Planet `json:"planets"`
	Position int      `json:"-" gorm:"not null"`
}

type Planet struct {
	ID       string `json:"id" gorm:"primaryKey"`
	Name     string `json:"name" gorm:"not null"`
	Title    string `json:"title" gorm:"not null"`
	GalaxyID string `json:"-" gorm:"not null;index"`
	Position int    `json:"-" gorm:"not null"`
}

func openCatalog(path string) (*gorm.DB, error) {
	db, err := gorm.Open(sqlite.Dialector{DriverName: "sqlite", DSN: path}, &gorm.Config{})
	if err != nil {
		return nil, fmt.Errorf("open SQLite catalog: %w", err)
	}
	sqlDB, err := db.DB()
	if err != nil {
		return nil, fmt.Errorf("get SQLite connection pool: %w", err)
	}
	// Keep SQLite operations serialized and :memory: on a single connection.
	sqlDB.SetMaxOpenConns(1)
	if err := db.AutoMigrate(&Galaxy{}, &Planet{}); err != nil {
		sqlDB.Close()
		return nil, fmt.Errorf("migrate SQLite catalog: %w", err)
	}
	if err := seedCatalog(db); err != nil {
		sqlDB.Close()
		return nil, fmt.Errorf("seed SQLite catalog: %w", err)
	}
	return db, nil
}

func seedCatalog(db *gorm.DB) error {
	var galaxies []Galaxy
	if err := json.Unmarshal(catalogSeed, &galaxies); err != nil {
		return err
	}
	var planets []Planet
	for galaxyPosition := range galaxies {
		galaxy := &galaxies[galaxyPosition]
		galaxy.Position = galaxyPosition
		for planetPosition, planet := range galaxy.Planets {
			planet.GalaxyID = galaxy.ID
			planet.Position = planetPosition
			planets = append(planets, planet)
		}
	}

	return db.Transaction(func(tx *gorm.DB) error {
		insertMissing := clause.OnConflict{Columns: []clause.Column{{Name: "id"}}, DoNothing: true}
		if err := tx.Clauses(insertMissing).Omit("Planets").Create(&galaxies).Error; err != nil {
			return err
		}
		return tx.Clauses(insertMissing).Create(&planets).Error
	})
}
