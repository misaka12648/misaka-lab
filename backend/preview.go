package main

import (
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
)

// 仅 Windows 阅读包在链接时写入清单。独立接口服务无需静态资源。
var previewManifest string

func previewFiles() (map[string]string, error) {
	if previewManifest == "" {
		return nil, nil
	}
	data, err := base64.StdEncoding.DecodeString(previewManifest)
	var files map[string]string
	if err != nil || json.Unmarshal(data, &files) != nil || len(files) == 0 {
		return nil, fmt.Errorf("预览清单无效，请重新获取预览包")
	}
	return files, nil
}

func checkPreview(root string) error {
	files, err := previewFiles()
	if err != nil || files == nil {
		return err
	}
	if root == "" {
		return fmt.Errorf("请完整解压后运行 start.cmd 或 start-alt.cmd")
	}
	for name, digest := range files {
		body, err := os.ReadFile(filepath.Join(root, name))
		if err != nil || fmt.Sprintf("%x", sha256.Sum256(body)) != digest {
			return fmt.Errorf("dist/%s 缺失、无法读取或已损坏，请将同一份压缩包完整解压到空目录", name)
		}
	}
	return nil
}
