# DShineeTools — Ad Blocker v2.0

> 🛡️ Extension chặn quảng cáo với kiến trúc **uBlock Origin** — Filter Engine, Cosmetic Filtering, Scriptlet Injection & Per-tab Stats.

## Kiến trúc

```
Extension/
├── manifest.json                  → Manifest V3
├── background/
│   └── service-worker.js          → Filter Manager + DNR Controller + Stats
├── engine/                        → 🔥 Filter Engine Core (uBO-style)
│   ├── filter-engine.js           → Parser & Compiler ABP/uBO syntax
│   ├── cosmetic-engine.js         → Cosmetic CSS + Scriptlet processor
│   └── rule-compiler.js           → Filter → DNR rules converter
├── filters/                       → 📋 Filter Lists (ABP syntax)
│   ├── youtube-filters.txt        → YouTube-specific rules
│   ├── spotify-filters.txt        → Spotify-specific rules
│   ├── general-ads.txt            → General ad blocking
│   ├── tracking.txt               → Tracking protection
│   └── custom-filters.txt         → User custom filters
├── content/
│   ├── content-script.js          → Generic cosmetic injector
│   ├── youtube.js                 → YouTube-specific (video ad acceleration)
│   └── spotify.js                 → Spotify-specific (audio ad mute)
├── styles/
│   ├── youtube-cosmetic.css       → Compiled cosmetic rules (YouTube)
│   └── spotify-cosmetic.css       → Compiled cosmetic rules (Spotify)
├── popup/
│   ├── popup.html                 → uBO-style popup UI
│   ├── popup.js                   → Popup logic
│   └── popup.css                  → Premium dark theme
└── icons/
```

## Cơ chế hoạt động (giống uBlock Origin)

### 1. Filter Engine — Parser & Compiler
- Đọc filter lists theo chuẩn **ABP/uBO syntax**
- Hỗ trợ: `||domain^`, `##selector`, `@@exception`, `$option`, `##+js(scriptlet)`
- Biên dịch network filters → **declarativeNetRequest** dynamic rules
- Biên dịch cosmetic filters → **CSS injection** per-domain

### 2. Network Blocking — declarativeNetRequest
- Dynamic rules được compile từ filter lists
- Chặn ad/tracking requests trước khi rời browser
- Hỗ trợ tới 5,000 dynamic rules

### 3. Cosmetic Filtering — CSS + Scriptlets
- Inject CSS ẩn ad elements per-domain
- Scriptlet injection: `set`, `abort-on-property-read`, `json-prune`, `no-setTimeout-if`, etc.
- MutationObserver cho dynamic content

### 4. Per-tab Stats — Badge counter
- Hiển thị số requests bị block per tab (giống uBO)
- Track riêng YouTube / Spotify / Network / Cosmetic

### 5. Power Button — Per-site Toggle
- Click nút nguồn để whitelist site hiện tại
- Tắt/bật chặn quảng cáo cho từng domain

## Filter List Syntax

```
! Comment
||doubleclick.net^                    → Block network request to domain
||youtube.com/pagead/*$script         → Block with resource type option
youtube.com##.ytp-ad-overlay          → Hide element on youtube.com
##.ad-banner                          → Hide element on all sites
@@||trusted.com/script.js             → Exception (allow)
youtube.com##+js(json-prune, adPlacements)  → Scriptlet injection
```

## Cài đặt

1. Mở `chrome://extensions/`
2. Bật **Developer mode**
3. Click **Load unpacked** → chọn thư mục `Extension/`

## Phiên bản

- **v2.0.0** — Kiến trúc uBlock Origin: Filter Engine, Cosmetic Engine, Scriptlet Injection, Per-tab stats
- **v1.0.0** — Hardcoded 4-layer ad blocker
