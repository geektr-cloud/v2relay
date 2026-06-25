package main

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"time"

	"github.com/metacubex/mihomo/log"
)

const (
	hashModeETag   = "etag"
	hashModeSHA256 = "sha256"
)

// httpClient 用独立 resolver，避开 main 中给 net.DefaultResolver 装的 panic 哨兵。
var httpClient = &http.Client{
	Transport: &http.Transport{
		DialContext: (&net.Dialer{
			Resolver: &net.Resolver{},
		}).DialContext,
	},
}

// configMeta 保存我们关心的两个标准响应头。
type configMeta struct {
	etag           string        // ETag 头，缺失时为 ""
	updateInterval time.Duration // profile-update-interval（小时），缺失时为 0
}

// parseConfigMeta 提取 ETag 和 profile-update-interval 头。
// profile-update-interval 按小数小时解析，下限为 1 分钟。
func parseConfigMeta(h http.Header) configMeta {
	m := configMeta{etag: h.Get("etag")}
	if v := h.Get("profile-update-interval"); v != "" {
		if hours, err := strconv.ParseFloat(v, 64); err == nil {
			if d := time.Duration(hours * float64(time.Hour)); d < time.Minute {
				m.updateInterval = time.Minute
			} else {
				m.updateInterval = d
			}
		}
	}
	return m
}

// requestConfig 向 configUrl 发起 HTTP 请求，200 时返回响应。
// 调用方负责关闭 resp.Body。
func requestConfig(method string) (*http.Response, error) {
	req, err := http.NewRequest(method, configUrl, nil)
	if err != nil {
		return nil, err
	}
	resp, err := httpClient.Do(req)
	if err != nil {
		return nil, err
	}
	if resp.StatusCode != http.StatusOK {
		resp.Body.Close()
		return nil, fmt.Errorf("unexpected status %d", resp.StatusCode)
	}
	return resp, nil
}

// FetchConfig 从 configUrl 单次获取配置，忽略缓存，返回原始字节。
// 任何失败（请求、非 200 状态、读取）都以 error 返回。用于 -t。
func FetchConfig() ([]byte, error) {
	resp, err := requestConfig(http.MethodGet)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	return io.ReadAll(resp.Body)
}

// WatchConfig 按计划从 configUrl 获取配置，每当内容变化时把原始字节推到返回的 channel。
//
// 变化检测：成功获取后，若响应带 ETag 则以其作为追踪哈希（hashMode "etag"）；
// 否则用 body 的 SHA-256（hashMode "sha256"）。追踪哈希不变时不推送。
// 处于 "etag" 模式时每轮先发 HEAD 请求，仅当 ETag 不同才发完整 GET。
//
// 每次有变化的获取都缓存到 homeDir/.config.yaml。失败时，若尚未推送过任何内容，
// 则读取缓存文件推送一次（若存在），随后以 1 分钟起、上限 1 小时的指数退避重试。
//
// 每轮之间的休眠优先用全局 updateInterval（秒）；为 0 时回退到
// profileUpdateInterval（来自响应头，默认 1 小时）。
func WatchConfig() <-chan []byte {
	out := make(chan []byte)

	go func() {
		profileUpdateInterval := time.Hour
		cachePath := filepath.Join(homeDir, ".config.yaml")
		emitted := false

		var hash, hashMode string

		// fetch 获取配置，更新 profileUpdateInterval、hash 和 hashMode。
		// 追踪哈希不变时 changed 为 false（此时 body 为 nil，不应推送）。
		fetch := func() (body []byte, changed bool, err error) {
			// 持有 ETag 时先用 HEAD 探测，未变化则跳过 GET。
			if hashMode == hashModeETag {
				if resp, herr := requestConfig(http.MethodHead); herr == nil {
					meta := parseConfigMeta(resp.Header)
					resp.Body.Close()
					if meta.updateInterval > 0 {
						profileUpdateInterval = meta.updateInterval
					}
					if meta.etag != "" && meta.etag == hash {
						return nil, false, nil
					}
				}
			}

			resp, err := requestConfig(http.MethodGet)
			if err != nil {
				return nil, false, err
			}
			defer resp.Body.Close()
			body, err = io.ReadAll(resp.Body)
			if err != nil {
				return nil, false, err
			}

			meta := parseConfigMeta(resp.Header)
			if meta.updateInterval > 0 {
				profileUpdateInterval = meta.updateInterval
			}

			newHash, newMode := meta.etag, hashModeETag
			if newHash == "" {
				sum := sha256.Sum256(body)
				newHash, newMode = hex.EncodeToString(sum[:]), hashModeSHA256
			}

			changed = newHash != hash
			hash, hashMode = newHash, newMode
			return body, changed, nil
		}

		for {
			body, changed, err := fetch()
			if err != nil {
				log.Warnln("retrieve config failed: %s", err.Error())

				// 尚未推送过任何内容：回退到缓存文件推送一次。
				if !emitted {
					if cached, rerr := os.ReadFile(cachePath); rerr == nil {
						out <- cached
						emitted = true
					}
				}

				// 指数退避重试：1 分钟起，上限 1 小时。
				backoff := time.Minute
				for {
					time.Sleep(backoff)
					if body, changed, err = fetch(); err == nil {
						break
					}
					log.Warnln("retrieve config failed: %s", err.Error())
					if backoff *= 2; backoff > time.Hour {
						backoff = time.Hour
					}
				}
			}

			if changed {
				if werr := os.WriteFile(cachePath, body, 0o644); werr != nil {
					log.Warnln("cache config failed: %s", werr.Error())
				}
				out <- body
				emitted = true
			}

			// 下一轮前休眠：优先 updateInterval（秒），否则 profileUpdateInterval（小时）。
			d := time.Duration(updateInterval) * time.Second
			if updateInterval == 0 {
				d = profileUpdateInterval
			}
			time.Sleep(d)
		}
	}()

	return out
}
