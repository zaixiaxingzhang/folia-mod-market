// client.mjs — 模组市场的渲染端。
//
// 主页导航末尾提供整页「模组市场」：
//   1. 顶部固定自适应分类栏（不随列表滚动）：把官方目录的全部分类固定在最上方一排，
//      已安装模组同样归入各自所属分类，且在窗口较窄或分类拥挤时自动收纳到「更多 ▾」面板；
//   2. 批量管理模式与单卡管理：支持勾选批量卸载、批量停用（取消启用）、批量启用、
//      批量更新与批量安装，同时支持单卡快捷停用/启用/卸载与网格/列表视图切换；
//   3. 安全边界不变：下载与 SHA-256 校验在 Node 端，安装、启用、停用与移入回收站卸载
//      全部走 Folia 宿主自己的桥接接口，不绕过任何一次宿主原生安全确认。

const CATALOG_ORIGIN = 'https://folium-compound.cielaniska.top';
const SELF_MOD_ID = 'mod-market';
const PREFS_STORAGE_KEY = 'folia-mod-market:prefs:v1';

const FALLBACK_CATEGORIES = [
    { id: 'visualizer', label: { 'zh-CN': '歌词动画', en: 'Lyric visualizers' } },
    { id: 'lyrics', label: { 'zh-CN': '歌词显示', en: 'Lyrics display' } },
    { id: 'playback', label: { 'zh-CN': '播放与队列', en: 'Playback & queue' } },
    { id: 'audio', label: { 'zh-CN': '音效', en: 'Sound' } },
    { id: 'interface', label: { 'zh-CN': '界面与交互', en: 'Interface' } },
    { id: 'background', label: { 'zh-CN': '背景与壁纸', en: 'Backgrounds' } },
    { id: 'system', label: { 'zh-CN': '系统集成', en: 'System integration' } },
    { id: 'data', label: { 'zh-CN': '数据与统计', en: 'Data & stats' } },
    { id: 'ai', label: { 'zh-CN': 'AI', en: 'AI tools' } },
    { id: 'sample', label: { 'zh-CN': '开发样例', en: 'Samples' } },
    { id: 'source', label: { 'zh-CN': '音源', en: 'Music sources' } },
    { id: 'other', label: { 'zh-CN': '其他', en: 'Other' } },
];

const PERMISSION_TEXT = {
    'filesystem.data': { zh: '读写它自己的数据文件', en: 'Read and write its own data file' },
    'playback.read': { zh: '读取当前播放状态', en: 'Read the playback state' },
    'playback.control': { zh: '控制播放：播放、暂停、跳转、切歌', en: 'Control playback: play, pause, seek, skip' },
    'playback.queue': { zh: '替换播放队列', en: 'Replace the play queue' },
    'equalizer.control': { zh: '调整均衡器', en: 'Control the equalizer' },
    'render.export': { zh: '导出歌词视频', en: 'Export lyric videos' },
    'net.fetch': { zh: '访问网络', en: 'Access the network' },
    'net.embed': { zh: '嵌入外部网页', en: 'Embed external web pages' },
    'theme.write': { zh: '覆盖或调整界面主题', en: 'Modify the UI theme' },
    'visualizer.mode': { zh: '切换歌词动画模式', en: 'Switch lyric visualizer mode' },
    'visualizer.background': { zh: '切换播放页背景类型', en: 'Switch player background type' },
    'visualizer.tuning': { zh: '调整歌词动画样式参数', en: 'Adjust lyric visualizer tuning' },
    'visualizer.renderQuality': { zh: '调整画布渲染质量', en: 'Adjust canvas render quality' },
    'visualizer.beatEffects': { zh: '调整智能动感效果', en: 'Adjust beat effects' },
    'visualizer.animationIntensity': { zh: '调整动画强度', en: 'Adjust animation intensity' },
    stageLayers: { zh: '在播放页上绘制图层', en: 'Draw layers on the player page' },
    'platform.netease.read': { zh: '读取网易云数据', en: 'Read NetEase data' },
    'platform.netease.write': { zh: '修改网易云数据', en: 'Write NetEase data' },
};

const EXPERIMENTAL_TEXT = {
    'platform.raw': { zh: '网易云实验接口', en: 'NetEase experimental API' },
    'omni.hooks': { zh: '音源替换钩子', en: 'Audio source hooks' },
    'omni.providers': { zh: '自定义音源', en: 'Custom providers' },
    'ponder.targets': { zh: '思索教程锚点', en: 'Ponder tutorial anchors' },
    'player.layout': { zh: '播放页布局', en: 'Player layout' },
    'remote.actions': { zh: '遥控窗口动作', en: 'Remote window actions' },
};

// 宿主 installModFromZip / uninstallMod / setModEnabled / 下载链路的错误码 → 一句人话。
const ERROR_TEXT = {
    'install-not-zip': '这个地址给的不是 zip 包。',
    'install-too-large': '包太大了，超过宿主的 64MB 上限。',
    'install-too-many-files': '包里的文件太多，宿主拒绝安装。',
    'install-corrupt-zip': 'zip 包损坏或读不出来。',
    'install-empty-zip': 'zip 是空的。',
    'install-no-manifest': '包里找不到 mod.json，可能不是模组包。',
    'install-invalid-manifest': 'mod.json 不合规，宿主拒绝安装。',
    'install-main-missing': '包里缺 main 入口文件。',
    'install-client-missing': '包里缺 client 入口文件。',
    'install-unsafe-path': '包里有越界路径，已拒绝安装。',
    'install-main-failed': '安装过程出错了。',
    'mod-system-disabled': '模组系统没有开启，先到设置里打开。',
    'community-off': '社区模组总开关未开启，请先在「设置 → 模组」中开启。',
    'mod-not-found': '找不到这个模组，可能已被移除。',
    'download-checksum-mismatch': '下载到的包与官方公布的 SHA-256 不符，已丢弃。',
    'download-timeout': '下载超时，检查一下网络或代理。',
    'download-empty': '下载到的是空文件，稍后重试。',
    'download-http-404': '官方站上没有这个文件（可能刚更新过，刷新试试）。',
    'market-no-checksum': '这个模组在 catalog 里没有哈希，为安全起见不装。',
    'market-bad-url': '下载地址不在官方站上，已拒绝。',
    'catalog-timeout': '读取模组市场超时。',
    'catalog-not-json': '模组市场返回的内容看不懂。',
    'catalog-unexpected-format': '模组市场的格式变了，本模组可能该更新了。',
    'no-install-bridge': '当前 Folia 版本没有开放安装接口，请把 Folia 升到 0.7.22 以上。',
    'no-uninstall-bridge': '当前 Folia 版本没有开放应用内卸载接口，请升级到 Folia 0.8+ 或手动打开模组目录删除。',
    'uninstall-not-user-mod': '内置模组无法卸载，只能停用。',
    'uninstall-declined': '已取消卸载。',
    'uninstall-trash-failed': '移入回收站失败，可能有文件正被占用。',
    'no-bridge': '找不到 Folia 的模组接口，模组系统可能没有开启。',
    'enable-declined': '已取消启用。',
};

const CSS = `
.mm-root{
  --mm-bg:#15151b;
  --mm-ink:#e9e9ef;
  --mm-muted:#8b8b97;
  --mm-line:color-mix(in srgb, var(--mm-ink) 12%, transparent);
  --mm-surface:color-mix(in srgb, var(--mm-ink) 5%, transparent);
  --mm-surface-2:color-mix(in srgb, var(--mm-ink) 9%, transparent);
  --mm-panel:color-mix(in srgb, var(--mm-ink) 7%, var(--mm-bg));
  --mm-accent:#b6a1f0;
  --mm-danger:#e2725b;
  --mm-ok:#3fbf94;
  --mm-warn:#e0a13a;
  position:relative;height:100%;min-height:0;display:flex;flex-direction:column;color:var(--mm-ink);
  font-family:var(--mm-font,inherit);font-size:13px;line-height:1.5;overflow:hidden;
}
.mm-root *{box-sizing:border-box}
.mm-root button{font:inherit;color:inherit;background:transparent;border:0;cursor:pointer}
.mm-root button:disabled{cursor:default;opacity:.42}
.mm-root input,.mm-root select{font:inherit}
.mm-root ::-webkit-scrollbar{width:8px;height:8px}
.mm-root ::-webkit-scrollbar-thumb{background:color-mix(in srgb,var(--mm-ink) 18%,transparent);border-radius:4px}

/* 顶部固定区（标题 + 固定分类栏 + 搜索工具栏 + 批量栏）全为 flex:none，永远不随卡片滚动 */
.mm-head{display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;padding:2px 0 8px;flex:none}
.mm-title{font-size:18px;font-weight:700;letter-spacing:.01em;display:flex;align-items:baseline;gap:8px;min-width:0}
.mm-title small{font-size:11.5px;font-weight:400;color:var(--mm-muted);letter-spacing:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mm-head-actions{margin-left:auto;display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.mm-meta{flex:1 1 100%;display:flex;flex-wrap:wrap;align-items:center;gap:4px 12px;font-size:11px;color:var(--mm-muted);min-height:0}
.mm-meta a{color:inherit;text-decoration:none;border-bottom:1px dotted var(--mm-line);cursor:pointer}
.mm-meta a:hover{color:var(--mm-ink)}

.mm-seg{display:inline-flex;align-items:center;padding:2px;border-radius:9px;border:1px solid var(--mm-line);background:var(--mm-surface);gap:2px}
.mm-seg button{display:inline-flex;align-items:center;justify-content:center;width:26px;height:24px;border-radius:7px;color:var(--mm-muted);transition:background .14s,color .14s}
.mm-seg button:hover{color:var(--mm-ink)}
.mm-seg button.is-on{background:color-mix(in srgb,var(--mm-accent) 24%,transparent);color:var(--mm-ink)}

.mm-btn{display:inline-flex;align-items:center;justify-content:center;gap:5px;border-radius:9px;padding:6px 12px;font-size:12px;
  border:1px solid var(--mm-line);background:var(--mm-surface);transition:background .14s,border-color .14s,color .14s,transform .14s;white-space:nowrap}
.mm-btn:hover:not(:disabled){background:var(--mm-surface-2);border-color:color-mix(in srgb,var(--mm-ink) 24%,transparent)}
.mm-btn.is-primary{background:var(--mm-accent);border-color:transparent;color:#12101a;font-weight:600}
.mm-btn.is-primary:hover:not(:disabled){filter:brightness(1.06)}
.mm-btn.is-active{background:color-mix(in srgb,var(--mm-accent) 22%,transparent);border-color:color-mix(in srgb,var(--mm-accent) 50%,transparent);color:var(--mm-ink);font-weight:600}
.mm-btn.is-ghost{background:transparent;border-color:transparent}
.mm-btn.is-ghost:hover:not(:disabled){background:var(--mm-surface);border-color:var(--mm-line)}
.mm-btn.is-outline{background:var(--mm-surface-2);border-color:color-mix(in srgb,var(--mm-ink) 24%,transparent)}
.mm-btn.is-danger{background:color-mix(in srgb,var(--mm-danger) 16%,transparent);border-color:color-mix(in srgb,var(--mm-danger) 42%,transparent);color:color-mix(in srgb,var(--mm-danger) 82%,var(--mm-ink))}
.mm-btn.is-danger:hover:not(:disabled){background:color-mix(in srgb,var(--mm-danger) 28%,transparent);border-color:color-mix(in srgb,var(--mm-danger) 64%,transparent);color:color-mix(in srgb,var(--mm-danger) 68%,var(--mm-ink))}
.mm-btn.is-danger-solid{background:var(--mm-danger);border-color:transparent;color:#fff;font-weight:600}
.mm-btn.is-danger-solid:hover:not(:disabled){filter:brightness(1.08)}
.mm-btn.is-small{padding:4px 9px;font-size:11.5px;border-radius:7px}
.mm-btn.is-icon{padding:4px 6px;border-radius:7px;min-width:26px;height:26px}
.mm-btn.is-icon-danger{color:var(--mm-muted);border-color:transparent;background:transparent}
.mm-btn.is-icon-danger:hover:not(:disabled){color:color-mix(in srgb,var(--mm-danger) 85%,var(--mm-ink));background:color-mix(in srgb,var(--mm-danger) 18%,transparent);border-color:color-mix(in srgb,var(--mm-danger) 36%,transparent)}

/* 顶部固定分类栏：单排不动，溢出自动收纳到右侧「更多 +N ▾」悬浮面板，永不拥挤换行 */
.mm-catbar{position:relative;z-index:20;flex:none;display:flex;align-items:center;gap:6px;
  padding:6px 0 9px;margin-bottom:8px;border-bottom:1px solid var(--mm-line)}
.mm-catbar-track{display:flex;align-items:center;flex-wrap:nowrap;gap:5px;flex:1 1 auto;min-width:0;overflow:hidden}
.mm-cat-pill{flex:none;display:inline-flex;align-items:center;gap:5px;height:30px;padding:0 11px;border-radius:999px;
  font-size:12px;border:1px solid var(--mm-line);background:var(--mm-surface);color:var(--mm-muted);
  transition:background .14s,border-color .14s,color .14s,opacity .14s;white-space:nowrap}
.mm-cat-pill[hidden]{display:none}
.mm-cat-pill:hover{color:var(--mm-ink);background:var(--mm-surface-2);border-color:color-mix(in srgb,var(--mm-ink) 22%,transparent)}
.mm-cat-pill.is-on{background:color-mix(in srgb,var(--mm-accent) 24%,transparent);
  border-color:color-mix(in srgb,var(--mm-accent) 52%,transparent);color:var(--mm-ink);font-weight:600}
.mm-cat-pill.is-zero:not(.is-on){opacity:.46}
.mm-cat-dot{width:5px;height:5px;border-radius:50%;background:var(--mm-ok);flex:none;opacity:.9}
.mm-cat-cnt{font-size:10.5px;line-height:1.4;padding:0 5px;border-radius:999px;
  background:color-mix(in srgb,var(--mm-ink) 10%,transparent);color:inherit;font-weight:500}
.mm-cat-pill.is-on .mm-cat-cnt{background:color-mix(in srgb,var(--mm-accent) 32%,transparent)}

.mm-cat-more{flex:none;display:inline-flex;align-items:center;gap:4px;height:30px;padding:0 10px;border-radius:999px;
  font-size:12px;border:1px solid color-mix(in srgb,var(--mm-ink) 18%,transparent);background:var(--mm-surface-2);
  color:var(--mm-ink);white-space:nowrap;transition:background .14s,border-color .14s}
.mm-cat-more[hidden]{display:none}
.mm-cat-more:hover,.mm-cat-more.is-open{border-color:color-mix(in srgb,var(--mm-accent) 52%,transparent);
  background:color-mix(in srgb,var(--mm-accent) 18%,transparent)}
.mm-cat-more svg{transition:transform .16s ease}
.mm-cat-more.is-open svg{transform:rotate(180deg)}

.mm-cat-pop{position:absolute;right:0;top:calc(100% + 4px);width:min(440px,100%);
  background:color-mix(in srgb,var(--mm-bg) 88%, var(--mm-ink) 12%);
  backdrop-filter:blur(18px);-webkit-backdrop-filter:blur(18px);
  border:1px solid color-mix(in srgb,var(--mm-ink) 18%,transparent);border-radius:14px;
  box-shadow:0 16px 44px rgba(0,0,0,.48);padding:10px;z-index:35;display:flex;flex-direction:column;gap:8px}
.mm-cat-pop[hidden]{display:none}
.mm-cat-pop-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:0 2px;font-size:11.5px;color:var(--mm-muted)}
.mm-cat-pop-toggle{font-size:11px;color:var(--mm-accent);padding:2px 6px;border-radius:6px}
.mm-cat-pop-toggle:hover{background:color-mix(in srgb,var(--mm-accent) 16%,transparent)}
.mm-cat-pop-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;max-height:280px;overflow-y:auto}
.mm-cat-pop-item{display:flex;align-items:center;gap:6px;padding:7px 9px;border-radius:9px;text-align:left;
  border:1px solid var(--mm-line);background:var(--mm-surface);color:var(--mm-ink);font-size:12px;
  transition:background .12s,border-color .12s}
.mm-cat-pop-item:hover{background:var(--mm-surface-2);border-color:color-mix(in srgb,var(--mm-ink) 24%,transparent)}
.mm-cat-pop-item.is-on{background:color-mix(in srgb,var(--mm-accent) 22%,transparent);
  border-color:color-mix(in srgb,var(--mm-accent) 52%,transparent);font-weight:600}
.mm-cat-pop-item.is-zero:not(.is-on){opacity:.48}
.mm-cat-pop-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mm-cat-pop-inst{font-size:10px;padding:1px 6px;border-radius:999px;white-space:nowrap;
  background:color-mix(in srgb,var(--mm-ok) 20%,transparent);color:var(--mm-ok);border:1px solid color-mix(in srgb,var(--mm-ok) 34%,transparent)}
.mm-cat-pop-cnt{font-size:11px;color:var(--mm-muted);flex:none}

/* 搜索与状态筛选工具栏 */
.mm-toolbar{display:flex;flex-wrap:wrap;align-items:center;gap:7px;padding:0 0 10px;flex:none}
.mm-search{position:relative;flex:1 1 190px;min-width:150px}
.mm-search input{width:100%;height:32px;padding:0 28px 0 30px;border-radius:9px;border:1px solid var(--mm-line);
  background:var(--mm-surface);color:var(--mm-ink);outline:none;font-size:12.5px}
.mm-search input:focus{border-color:color-mix(in srgb,var(--mm-accent) 60%,var(--mm-line))}
.mm-search .mm-search-ico{position:absolute;left:9px;top:50%;transform:translateY(-50%);opacity:.48;pointer-events:none;display:flex}
.mm-search-clear{position:absolute;right:6px;top:50%;transform:translateY(-50%);width:20px;height:20px;border-radius:50%;
  display:flex;align-items:center;justify-content:center;color:var(--mm-muted)}
.mm-search-clear[hidden]{display:none}
.mm-search-clear:hover{color:var(--mm-ink);background:var(--mm-surface-2)}

.mm-chips{display:flex;flex-wrap:wrap;gap:4px}
.mm-chip{display:inline-flex;align-items:center;gap:4px;height:30px;border-radius:999px;padding:0 10px;font-size:11.5px;
  border:1px solid transparent;background:var(--mm-surface);color:var(--mm-muted);white-space:nowrap;transition:background .14s,color .14s,border-color .14s}
.mm-chip:hover{color:var(--mm-ink);background:var(--mm-surface-2)}
.mm-chip.is-on{background:color-mix(in srgb,var(--mm-accent) 22%,transparent);color:var(--mm-ink);
  border-color:color-mix(in srgb,var(--mm-accent) 46%,transparent);font-weight:600}
.mm-chip b{font-weight:500;font-size:10.5px;opacity:.75}

.mm-selects{display:flex;align-items:center;gap:5px;flex:none}
.mm-select{height:30px;padding:0 8px;border-radius:8px;border:1px solid var(--mm-line);
  background:var(--mm-surface);color:var(--mm-ink);font-size:11.5px;outline:none;cursor:pointer}
.mm-select:hover,.mm-select:focus{border-color:color-mix(in srgb,var(--mm-accent) 52%,var(--mm-line))}
.mm-select option{background:var(--mm-panel);color:var(--mm-ink)}

/* 批量操作停靠栏（固定不随列表滚动） */
.mm-batchbar{flex:none;display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:0 0 10px;padding:8px 11px;
  border-radius:11px;background:color-mix(in srgb,var(--mm-accent) 12%,var(--mm-surface));
  border:1px solid color-mix(in srgb,var(--mm-accent) 34%,transparent)}
.mm-batchbar[hidden]{display:none}
.mm-batch-left{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.mm-batch-count{font-size:12px;font-weight:650;padding:2px 8px;border-radius:999px;
  background:color-mix(in srgb,var(--mm-accent) 24%,transparent);color:var(--mm-ink);white-space:nowrap}
.mm-batch-right{margin-left:auto;display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.mm-batch-run{flex:1 1 100%;display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.mm-batch-run-text{font-size:12px;color:var(--mm-ink);min-width:0;flex:1}
.mm-batch-bar{width:140px;height:5px;border-radius:99px;background:color-mix(in srgb,var(--mm-ink) 14%,transparent);overflow:hidden;flex:none}
.mm-batch-bar i{display:block;height:100%;background:var(--mm-accent);border-radius:99px;transition:width .2s ease}

.mm-banner{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin:0 0 10px;padding:8px 12px;border-radius:10px;
  background:color-mix(in srgb,var(--mm-accent) 14%,transparent);border:1px solid color-mix(in srgb,var(--mm-accent) 32%,transparent);font-size:12px}
.mm-banner.is-warn{background:color-mix(in srgb,#e0a13a 14%,transparent);border-color:color-mix(in srgb,#e0a13a 36%,transparent)}
.mm-banner .mm-btn{margin-left:auto}

/* 独立滚动区域 + 浮层滚动条 */
.mm-body-wrap{flex:1;min-height:0;position:relative;display:flex}
.mm-body{flex:1;min-height:0;overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;
  scrollbar-width:none;-ms-overflow-style:none;
  padding:0 2px calc(var(--mm-safe-bottom, 0px) + 26px)}
.mm-body::-webkit-scrollbar{width:0;height:0}
.mm-root.is-sheet-open .mm-body,.mm-root.is-confirm-open .mm-body{pointer-events:none}
.mm-sb{position:absolute;top:2px;bottom:2px;right:1px;width:9px;z-index:6;pointer-events:none;
  opacity:0;transition:opacity .24s ease}
.mm-sb.is-on{opacity:1}
.mm-sb i{position:absolute;left:2px;right:2px;border-radius:99px;
  background:color-mix(in srgb,var(--mm-ink) 26%,transparent);will-change:transform}

/* 网格视图 */
.mm-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(248px,1fr));gap:12px}
.mm-card{position:relative;display:flex;flex-direction:column;border-radius:13px;overflow:hidden;border:1px solid var(--mm-line);
  background:var(--mm-surface);transition:border-color .16s,transform .16s,background .16s,box-shadow .16s;cursor:pointer}
.mm-card:hover{border-color:color-mix(in srgb,var(--mm-ink) 26%,transparent);transform:translateY(-1px);
  background:color-mix(in srgb,var(--mm-ink) 7%,transparent)}
.mm-card.is-selected{border-color:color-mix(in srgb,var(--mm-accent) 78%,transparent);
  background:color-mix(in srgb,var(--mm-accent) 12%,var(--mm-surface));
  box-shadow:0 0 0 1px color-mix(in srgb,var(--mm-accent) 42%,transparent)}
.mm-thumb{position:relative;aspect-ratio:16/9;background:color-mix(in srgb,var(--mm-ink) 10%,transparent);overflow:hidden;flex:none}
.mm-thumb.is-pending::after{content:'';position:absolute;inset:0;pointer-events:none;
  background:linear-gradient(100deg,transparent 18%,rgba(255,255,255,.07) 42%,transparent 66%);
  background-size:220% 100%;animation:mmShimmer 1.5s linear infinite}
@keyframes mmShimmer{0%{background-position:130% 0}100%{background-position:-90% 0}}
.mm-thumb img{width:100%;height:100%;object-fit:cover;display:block;opacity:0;transition:opacity .34s ease}
.mm-thumb img.is-ready{opacity:1}
.mm-thumb .mm-ph{width:100%;height:100%;display:flex;align-items:center;justify-content:center;
  font-size:24px;font-weight:700;opacity:.28;letter-spacing:.04em}
.mm-card-badges{position:absolute;left:8px;top:8px;display:flex;gap:4px;flex-wrap:wrap;max-width:calc(100% - 16px)}
.mm-root.is-batch .mm-card-badges{max-width:calc(100% - 46px)}
.mm-tag{font-size:10px;line-height:1.6;padding:0 7px;border-radius:999px;background:rgba(10,10,14,.64);color:#f2f2f7;
  backdrop-filter:blur(6px);border:1px solid rgba(255,255,255,.14);white-space:nowrap}
.mm-tag.is-official{background:rgba(88,64,168,.76);border-color:rgba(180,160,255,.5)}
.mm-tag.is-beta{background:rgba(150,102,20,.76);border-color:rgba(240,190,110,.5)}
.mm-tag.is-update{background:rgba(20,120,90,.82);border-color:rgba(120,230,190,.55)}
.mm-tag.is-enabled{background:rgba(24,116,86,.78);border-color:rgba(120,230,190,.42)}
.mm-tag.is-disabled{background:rgba(116,84,26,.72);border-color:rgba(240,190,110,.38)}
.mm-tag.is-cat{background:rgba(18,18,26,.68);border-color:rgba(255,255,255,.16);color:#dadce6}

.mm-check{position:absolute;right:8px;top:8px;z-index:4;width:22px;height:22px;border-radius:7px;
  display:flex;align-items:center;justify-content:center;background:rgba(10,10,16,.66);
  border:1.5px solid rgba(255,255,255,.45);color:transparent;backdrop-filter:blur(6px);
  transition:background .14s,border-color .14s,color .14s,transform .12s}
.mm-card.is-selected .mm-check{background:var(--mm-accent);border-color:var(--mm-accent);color:#12101a;transform:scale(1.04)}
.mm-check-self{position:absolute;right:8px;top:8px;z-index:4;font-size:10px;padding:1px 7px;border-radius:999px;
  background:rgba(12,12,18,.74);border:1px solid rgba(255,255,255,.22);color:#d0d0dc;backdrop-filter:blur(6px)}

.mm-card-main{padding:10px 11px 0;display:flex;flex-direction:column;gap:4px;min-width:0;flex:1}
.mm-card-name{font-size:13.5px;font-weight:650;line-height:1.35;display:flex;align-items:baseline;gap:6px;min-width:0}
.mm-card-name-txt{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mm-card-name span.mm-ver{font-size:10.5px;font-weight:400;color:var(--mm-muted);flex:none}
.mm-card-by{font-size:11px;color:var(--mm-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mm-card-desc{font-size:11.5px;line-height:1.6;color:color-mix(in srgb,var(--mm-ink) 72%,transparent);
  display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;white-space:pre-wrap;word-break:break-word;margin:2px 0 0}
.mm-card-foot{display:flex;align-items:center;gap:5px;padding:9px 11px 11px;margin-top:auto}
.mm-card-foot-acts{margin-left:auto;display:flex;align-items:center;gap:5px;flex:none}
.mm-perm-dot{font-size:10.5px;color:var(--mm-muted);display:inline-flex;align-items:center;gap:4px;min-width:0;flex:1;overflow:hidden;
  text-overflow:ellipsis;white-space:nowrap}

/* 紧凑列表视图（适合快速扫览分类与高效批量管理） */
.mm-grid.is-list{display:flex;flex-direction:column;gap:6px}
.mm-grid.is-list .mm-card{flex-direction:row;align-items:center;padding:8px 10px;gap:10px;border-radius:11px}
.mm-grid.is-list .mm-card:hover{transform:none}
.mm-grid.is-list .mm-thumb{width:76px;height:44px;aspect-ratio:auto;border-radius:8px}
.mm-grid.is-list .mm-thumb .mm-card-badges{display:none}
.mm-grid.is-list .mm-thumb .mm-ph{font-size:14px}
.mm-grid.is-list .mm-check{position:static;flex:none;order:-2}
.mm-grid.is-list .mm-check-self{position:static;flex:none;order:-2}
.mm-grid.is-list .mm-card-main{padding:0;gap:2px}
.mm-grid.is-list .mm-card-desc{-webkit-line-clamp:1;margin:0}
.mm-grid.is-list .mm-card-foot{padding:0;margin-top:0;flex:none}
.mm-grid.is-list .mm-perm-dot{display:none}
.mm-list-badges{display:none;align-items:center;gap:4px;flex-wrap:wrap}
.mm-grid.is-list .mm-list-badges{display:inline-flex}
.mm-list-badges .mm-pill{font-size:10px;padding:0 6px;line-height:1.6}

.mm-progress{height:2px;border-radius:2px;background:color-mix(in srgb,var(--mm-ink) 12%,transparent);overflow:hidden;margin-top:6px}
.mm-progress i{display:block;height:100%;width:38%;border-radius:2px;background:var(--mm-accent);animation:mmSlide 1.1s ease-in-out infinite}
@keyframes mmSlide{0%{transform:translateX(-100%)}100%{transform:translateX(320%)}}
.mm-job{font-size:11px;color:var(--mm-muted);padding:0 11px 8px;display:flex;align-items:center;gap:6px}
.mm-job.is-err{margin:4px 10px 2px;padding:6px 9px;border-radius:8px;line-height:1.5;white-space:normal;
  word-break:break-word;background:color-mix(in srgb,#e2725b 14%,transparent);
  border:1px solid color-mix(in srgb,#e2725b 34%,transparent);color:#e88d7d}
.mm-grid.is-list .mm-job{padding:0;font-size:11px}

/* ---------------------------------------------------------- 详情：底部卡片 */

.mm-sheet-wrap{position:absolute;inset:0;z-index:40;display:flex;align-items:flex-end;justify-content:center;
  padding-top:10px;opacity:0;pointer-events:none;transition:opacity .18s ease}
.mm-sheet-wrap[hidden]{display:none}
.mm-sheet-wrap.is-open{opacity:1;pointer-events:auto}
.mm-sheet-backdrop{position:absolute;inset:0;background:rgba(6,6,10,.68)}
.mm-sheet{position:relative;width:min(560px,100%);max-height:100%;display:flex;flex-direction:column;
  background:var(--mm-panel);border-radius:20px 20px 0 0;overflow:hidden;
  box-shadow:0 -18px 56px rgba(0,0,0,.46), inset 0 1px 0 color-mix(in srgb,var(--mm-ink) 10%,transparent);
  transform:translateY(103%);transition:transform .34s cubic-bezier(.22,.9,.28,1)}
.mm-sheet-wrap.is-open .mm-sheet{transform:translateY(0)}
.mm-sheet-grab{position:absolute;top:7px;left:50%;transform:translateX(-50%);width:34px;height:4px;border-radius:99px;
  background:color-mix(in srgb,var(--mm-ink) 26%,transparent);z-index:3}
.mm-sheet-close{position:absolute;right:10px;top:10px;z-index:4;width:30px;height:30px;border-radius:50%;
  display:flex;align-items:center;justify-content:center;background:rgba(10,10,14,.55);backdrop-filter:blur(8px);
  border:1px solid rgba(255,255,255,.18);color:#fff;transition:background .14s,transform .14s}
.mm-sheet-close:hover{background:rgba(10,10,14,.78);transform:scale(1.04)}
.mm-sheet-scroll{flex:1;min-height:0;overflow-y:scroll;overflow-x:hidden;overscroll-behavior:contain;
  scrollbar-gutter:stable}

.mm-sheet-cover{position:relative;aspect-ratio:16/9;background:color-mix(in srgb,var(--mm-ink) 10%,transparent)}
.mm-sheet-cover img{width:100%;height:100%;object-fit:cover;display:block;opacity:0;transition:opacity .34s ease}
.mm-sheet-cover img.is-ready{opacity:1}
.mm-sheet-cover.is-zoomable{cursor:zoom-in}
.mm-sheet-cover .mm-ph{width:100%;height:100%;display:flex;align-items:center;justify-content:center;
  font-size:34px;font-weight:700;opacity:.26;letter-spacing:.04em}
.mm-zoom{position:absolute;right:10px;bottom:10px;font-size:10.5px;line-height:1.7;padding:1px 9px;border-radius:999px;
  background:rgba(10,10,14,.62);border:1px solid rgba(255,255,255,.2);color:#f2f2f7;display:inline-flex;
  align-items:center;gap:4px;backdrop-filter:blur(6px)}

.mm-sheet-body{padding:15px 16px 20px;display:flex;flex-direction:column;gap:15px}
.mm-sheet-title{font-size:21px;font-weight:750;line-height:1.28;display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.mm-sheet-title .mm-ver{font-size:12px;font-weight:400;color:var(--mm-muted)}
.mm-sheet-meta{display:flex;flex-wrap:wrap;gap:5px 16px;font-size:11.5px;color:var(--mm-muted);margin-top:-8px}
.mm-sheet-meta i{font-style:normal;opacity:.7;margin-right:4px}

.mm-linkrow{display:flex;gap:8px;flex-wrap:wrap}
.mm-link-btn{display:inline-flex;align-items:center;gap:6px;padding:7px 12px;border-radius:10px;font-size:12px;
  border:1px solid color-mix(in srgb,var(--mm-ink) 20%,transparent);background:var(--mm-surface-2);
  color:var(--mm-ink);cursor:pointer;transition:background .14s,border-color .14s,transform .14s}
.mm-link-btn:hover{background:color-mix(in srgb,var(--mm-ink) 14%,transparent);
  border-color:color-mix(in srgb,var(--mm-accent) 45%,transparent);transform:translateY(-1px)}
.mm-link-btn svg{opacity:.7}

.mm-block{display:flex;flex-direction:column;gap:7px}
.mm-block h4{margin:0;font-size:11.5px;font-weight:600;color:var(--mm-muted);letter-spacing:.03em}
.mm-desc{font-size:12.5px;line-height:1.82;white-space:pre-wrap;word-break:break-word;
  color:color-mix(in srgb,var(--mm-ink) 90%,transparent)}
.mm-desc.is-clamp{display:-webkit-box;-webkit-line-clamp:6;-webkit-box-orient:vertical;overflow:hidden}
.mm-expand{align-self:flex-start;font-size:12px;color:var(--mm-accent);padding:1px 0;display:inline-flex;align-items:center;gap:4px}
.mm-expand[hidden]{display:none}
.mm-expand:hover{text-decoration:underline}

.mm-list{display:flex;flex-direction:column;gap:6px;font-size:12px}
.mm-list div{display:flex;gap:7px;align-items:baseline;flex-wrap:wrap}
.mm-list em{font-style:normal;color:var(--mm-muted);font-size:11px}
.mm-pill{display:inline-block;font-size:10.5px;padding:1px 7px;border-radius:999px;background:var(--mm-surface-2);
  border:1px solid var(--mm-line);color:var(--mm-muted);white-space:nowrap}
.mm-pill.is-official{background:color-mix(in srgb,var(--mm-accent) 26%,transparent);border-color:transparent;color:var(--mm-ink)}
.mm-pill.is-beta{background:color-mix(in srgb,#e0a13a 30%,transparent);border-color:transparent;color:var(--mm-ink)}
.mm-pill.is-update{background:color-mix(in srgb,#3fbf94 26%,transparent);border-color:transparent;color:var(--mm-ink)}
.mm-pill.is-enabled{background:color-mix(in srgb,#3fbf94 20%,transparent);border-color:color-mix(in srgb,#3fbf94 36%,transparent);color:var(--mm-ok)}
.mm-pill.is-disabled{background:color-mix(in srgb,#e0a13a 18%,transparent);border-color:color-mix(in srgb,#e0a13a 34%,transparent);color:var(--mm-warn)}
.mm-kv{display:grid;grid-template-columns:76px 1fr;gap:5px 10px;font-size:11.5px;line-height:1.7}
.mm-kv dt{color:var(--mm-muted)}
.mm-kv dd{margin:0;word-break:break-word}
.mm-kv code{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:10.5px;opacity:.8}

.mm-sheet-footer{flex:none;padding:10px 16px calc(12px + var(--mm-safe-bottom, 0px));
  border-top:1px solid var(--mm-line);background:var(--mm-panel)}
.mm-sheet-footer-row{display:flex;align-items:center;gap:8px}
.mm-sheet-footer-row .mm-btn{flex:1;justify-content:center;height:40px;border-radius:11px;font-size:13px;font-weight:600}
.mm-sheet-footer-row .mm-btn.is-compact{flex:0 0 auto;padding:0 16px}
.mm-sheet-footer .mm-err{font-size:11.5px;color:#e88d7d;line-height:1.55;margin-bottom:8px;padding:6px 9px;border-radius:8px;
  background:color-mix(in srgb,#e2725b 14%,transparent);border:1px solid color-mix(in srgb,#e2725b 32%,transparent)}

/* 批量卸载二次确认弹窗 */
.mm-confirm-wrap{position:absolute;inset:0;z-index:55;display:flex;align-items:center;justify-content:center;padding:18px;
  opacity:0;pointer-events:none;transition:opacity .16s ease}
.mm-confirm-wrap[hidden]{display:none}
.mm-confirm-wrap.is-open{opacity:1;pointer-events:auto}
.mm-confirm-backdrop{position:absolute;inset:0;background:rgba(6,6,10,.72);backdrop-filter:blur(4px)}
.mm-confirm{position:relative;width:min(440px,100%);max-height:86%;display:flex;flex-direction:column;gap:12px;
  padding:18px;border-radius:16px;background:var(--mm-panel);
  border:1px solid color-mix(in srgb,var(--mm-ink) 18%,transparent);box-shadow:0 22px 60px rgba(0,0,0,.55)}
.mm-confirm-head{display:flex;align-items:center;gap:10px;font-size:15px;font-weight:700}
.mm-confirm-ico{width:34px;height:34px;border-radius:10px;display:flex;align-items:center;justify-content:center;flex:none;
  background:color-mix(in srgb,var(--mm-danger) 18%,transparent);color:#f3a395;border:1px solid color-mix(in srgb,var(--mm-danger) 36%,transparent)}
.mm-confirm-desc{font-size:12px;color:var(--mm-muted);line-height:1.7}
.mm-confirm-list{display:flex;flex-wrap:wrap;gap:6px;max-height:180px;overflow-y:auto;padding:8px;border-radius:10px;
  background:var(--mm-surface);border:1px solid var(--mm-line)}
.mm-confirm-note{font-size:11.5px;color:var(--mm-warn);line-height:1.55}
.mm-confirm-foot{display:flex;justify-content:flex-end;gap:8px;margin-top:2px}

/* 封面放大：盖住整张卡片 */
.mm-lightbox{position:absolute;inset:0;z-index:60;display:flex;align-items:center;justify-content:center;padding:18px;
  background:rgba(4,4,8,.93);opacity:0;pointer-events:none;transition:opacity .2s ease;cursor:zoom-out;
  overflow:hidden}
.mm-lightbox.is-open{opacity:1;pointer-events:auto}
.mm-lightbox img{max-width:100%;max-height:100%;object-fit:contain;border-radius:10px;
  box-shadow:0 24px 70px rgba(0,0,0,.6);transform-origin:center center;will-change:transform;
  transition:transform .12s ease-out;user-select:none;-webkit-user-drag:none}
.mm-lightbox.is-zoomed{cursor:grab}
.mm-lightbox.is-dragging{cursor:grabbing}
.mm-lightbox.is-dragging img{transition:none}
.mm-lb-close{position:absolute;right:14px;top:14px;width:36px;height:36px;border-radius:50%;display:flex;
  align-items:center;justify-content:center;background:rgba(10,10,14,.72);border:1px solid rgba(255,255,255,.24);
  color:#fff;z-index:3;box-shadow:0 6px 20px rgba(0,0,0,.45);backdrop-filter:blur(8px)}
.mm-lb-close:hover{background:rgba(10,10,14,.85)}
.mm-lb-hint{position:absolute;left:14px;top:16px;font-size:11px;color:#fffc;z-index:3;
  background:rgba(10,10,14,.6);border:1px solid rgba(255,255,255,.16);border-radius:999px;padding:4px 12px;
  pointer-events:none;white-space:nowrap;backdrop-filter:blur(8px)}
.mm-lightbox .mm-ph{font-size:40px;opacity:.4}

/* 加载失败与空态 */
.mm-retry{max-width:400px;margin:44px auto;display:flex;flex-direction:column;align-items:center;gap:10px;text-align:center}
.mm-retry-icon{width:46px;height:46px;border-radius:50%;display:flex;align-items:center;justify-content:center;
  background:color-mix(in srgb,#e0a13a 16%,transparent);color:#e0a13a;
  border:1px solid color-mix(in srgb,#e0a13a 34%,transparent)}
.mm-retry-title{font-size:14px;font-weight:650}
.mm-retry-text{font-size:12px;color:var(--mm-muted);line-height:1.75;max-width:340px}
.mm-retry-actions{display:flex;gap:8px;margin-top:4px;flex-wrap:wrap;justify-content:center}
.mm-state{padding:34px 6px;text-align:center;color:var(--mm-muted);font-size:12.5px;line-height:1.9}
.mm-empty{padding:44px 10px;text-align:center;color:var(--mm-muted);font-size:12.5px}
.mm-card.is-hidden,.mm-empty.is-hidden{display:none}
`.trim();

const SVG_SEARCH =
    '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" ' +
    'stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.6-3.6"/></svg>';
const SVG_REFRESH =
    '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" ' +
    'stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 1 1-3-6.7"/><path d="M21 3v6h-6"/></svg>';
const SVG_CLOSE =
    '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" ' +
    'stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>';
const SVG_ZOOM =
    '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" ' +
    'stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="6"/><path d="M11 8v6M8 11h6M20 20l-4.2-4.2"/></svg>';
const SVG_SOURCE =
    '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" ' +
    'stroke-linecap="round" stroke-linejoin="round"><path d="m9 18-6-6 6-6"/><path d="m15 6 6 6-6 6"/></svg>';
const SVG_GLOBE =
    '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" ' +
    'stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a15 15 0 0 1 0 18M12 3a15 15 0 0 0 0 18"/></svg>';
const SVG_DOWNLOAD =
    '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" ' +
    'stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11"/><path d="m7.5 10.5 4.5 4.5 4.5-4.5"/><path d="M5 19h14"/></svg>';
const SVG_CHEVRON =
    '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.2" ' +
    'stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>';
const SVG_WARN =
    '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" ' +
    'stroke-linecap="round" stroke-linejoin="round"><path d="M12 8v5"/><circle cx="12" cy="16.5" r=".6" fill="currentColor"/>' +
    '<path d="M10.3 3.9 2.6 17.2A1.9 1.9 0 0 0 4.3 20h15.4a1.9 1.9 0 0 0 1.7-2.8L13.7 3.9a1.9 1.9 0 0 0-3.4 0Z"/></svg>';
const SVG_CHECK_BOX =
    '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" ' +
    'stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="4"/><path d="m8 12 2.8 2.8L16.5 9"/></svg>';
const SVG_CHECK =
    '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.6" ' +
    'stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';
const SVG_TRASH =
    '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" ' +
    'stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/></svg>';
const SVG_GRID =
    '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" ' +
    'stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>';
const SVG_LIST =
    '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" ' +
    'stroke-linecap="round" stroke-linejoin="round"><path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/></svg>';

export default function activate(folium) {
    if (!folium || folium.env?.context !== 'main') return undefined;

    let locale = 'zh-CN';
    const isZh = () => /^zh/i.test(String(locale));
    const t = (zh, en) => (isZh() ? zh : en);

    const log = (message) => {
        try {
            folium.log?.info?.(`[市场] ${message}`);
        } catch (_) {}
    };
    const warn = (message) => {
        try {
            folium.log?.warn?.(`[市场] ${message}`);
        } catch (_) {}
    };
    const toast = (message, type) => {
        try {
            folium.ui?.toast?.(message, type ? { type } : undefined);
        } catch (_) {}
    };

    const esc = (value) =>
        String(value ?? '').replace(/[&<>"']/g, (character) => ({
            '&': '&amp;',
            '<': '&lt;',
            '>': '&gt;',
            '"': '&quot;',
            "'": '&#39;',
        })[character]);

    const bridge = () => {
        try {
            return window.electron?.mods ?? null;
        } catch (_) {
            return null;
        }
    };

    const rpc = async (name, payload) => {
        try {
            return await folium.rpc.call(name, payload);
        } catch (error) {
            warn(`rpc ${name} 失败：${String(error?.message || error)}`);
            return { ok: false, error: String(error?.message || error) };
        }
    };

    const humanError = (code) => {
        const raw = String(code ?? '');
        const key = raw.split(':')[0];
        if (ERROR_TEXT[key]) return ERROR_TEXT[key];
        if (raw.startsWith('install-invalid-manifest')) return ERROR_TEXT['install-invalid-manifest'];
        if (/^download-http-\d+$/.test(raw)) return t(`下载失败（HTTP ${raw.slice(-3)}）。`, `Download failed (HTTP ${raw.slice(-3)}).`);
        if (/^catalog-http-\d+$/.test(raw)) return t(`读取模组市场失败（HTTP ${raw.slice(-3)}）。`, `Catalog request failed (HTTP ${raw.slice(-3)}).`);
        return raw || t('未知错误', 'Unknown error');
    };

    const loadUiPrefs = () => {
        try {
            const raw = window.localStorage?.getItem?.(PREFS_STORAGE_KEY);
            const parsed = raw ? JSON.parse(raw) : null;
            return parsed && typeof parsed === 'object' ? parsed : {};
        } catch (_) {
            return {};
        }
    };

    const saveUiPrefs = (patch) => {
        try {
            const current = loadUiPrefs();
            window.localStorage?.setItem?.(PREFS_STORAGE_KEY, JSON.stringify({ ...current, ...patch }));
        } catch (_) {}
    };

    /* ------------------------------------------------------------- 设置项 */

    const L = (zh, en) => ({ 'zh-CN': zh, en });

    let settingsHandle = null;
    try {
        settingsHandle = folium.registries?.settingsSections?.register?.({
            id: 'prefs',
            label: L('模组市场', 'Mod market'),
            description: L(
                '市场页在首页导航末尾，顶部固定分类栏且已装模组也会出现在对应分类中，支持批量卸载、批量停用/启用与批量更新。',
                'The market lives at the end of the home navigation with a pinned category bar (including installed mods) and batch manage actions.'
            ),
            settings: [
                {
                    key: 'autoCheck',
                    type: 'boolean',
                    defaultValue: true,
                    label: L('打开市场时自动刷新', 'Refresh when the market opens'),
                    description: L('关闭后只在点刷新时联网，其余时间用本地缓存。', 'When off, only the refresh button goes online.'),
                },
                {
                    key: 'showPreview',
                    type: 'boolean',
                    defaultValue: true,
                    label: L('显示预览图', 'Show preview images'),
                    description: L('预览图来自官方站，关闭后只显示首字母占位。', 'Previews come from the official site; off shows a letter placeholder.'),
                },
                {
                    key: 'betaChannel',
                    type: 'boolean',
                    defaultValue: false,
                    label: L('显示 Beta 模组', 'Show beta mods'),
                    description: L(
                        'Beta 只过了安全审查，功能可能跑不起来，多数人用不上；来源筛选里也能随时切换。',
                        'Beta mods passed the security review only and may not work at all. The origin filter can switch them too.'
                    ),
                },
            ],
        });
    } catch (error) {
        warn(`设置区注册失败：${String(error?.message || error)}`);
    }

    const readSettings = () => {
        let raw = null;
        try {
            raw = settingsHandle?.settings?.get?.() ?? null;
        } catch (_) {
            raw = null;
        }
        const value = raw && typeof raw === 'object' ? raw : {};
        return {
            autoCheck: value.autoCheck !== false,
            showPreview: value.showPreview !== false,
            betaChannel: value.betaChannel === true,
        };
    };

    /* --------------------------------------------------------------- 状态 */

    const initialPrefs = loadUiPrefs();

    const state = {
        catalog: null, // { mods, categories, fetchedAt, source, stale, error }
        installed: new Map(), // id -> { version, name, author, description, category, kind, permissions, ... }
        host: new Map(), // id -> { enabled, sourcesOff, sources, status, version, signature, tier, kind, uninstallable }
        loading: false,
        error: null,
        query: '',
        category: 'all', // 'all' | category.id
        statusFilter: 'all', // all | installed | enabled | disabled | updates
        originFilter: 'all', // all | official | community | beta | local
        sort: ['installed', 'name', 'updated'].includes(initialPrefs.sort) ? initialPrefs.sort : 'installed',
        view: initialPrefs.view === 'list' ? 'list' : 'grid',
        batchMode: false,
        selected: new Set(),
        batchRun: null, // null | { kind, total, current, currentName, ok, skipped, failed, cancelled }
        confirmUninstall: null, // null | { targets: row[], skippedSelf: boolean, skippedBuiltin: number }
        catPopOpen: false,
        catPopAll: false,
        overflowCategoryIds: [],
        detailId: null,
        expanded: new Set(),
        jobs: new Map(), // id -> { phase, error }
        mounted: false,
    };

    const parseVersion = (version) => {
        const match = /^(\d+)\.(\d+)\.(\d+)/.exec(String(version ?? '').trim());
        return match ? { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]) } : null;
    };

    const compareVersion = (left, right) => {
        const a = parseVersion(left);
        const b = parseVersion(right);
        if (!a || !b) return String(left ?? '').localeCompare(String(right ?? ''));
        if (a.major !== b.major) return a.major - b.major;
        if (a.minor !== b.minor) return a.minor - b.minor;
        return a.patch - b.patch;
    };

    const formatSize = (bytes) => {
        const value = Number(bytes) || 0;
        if (value <= 0) return '';
        if (value < 1024) return `${value} B`;
        if (value < 1024 * 1024) return `${(value / 1024).toFixed(0)} KB`;
        return `${(value / 1024 / 1024).toFixed(1)} MB`;
    };

    const formatTime = (stamp) => {
        if (!stamp) return '';
        const date = new Date(stamp);
        if (Number.isNaN(date.getTime())) return '';
        const pad = (value) => String(value).padStart(2, '0');
        return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
    };

    const relativeTime = (stamp) => {
        const time = Number(stamp) || 0;
        if (!time) return '';
        const diff = Math.max(0, Date.now() - time);
        const minute = 60 * 1000;
        if (diff < minute) return t('刚刚', 'just now');
        if (diff < 60 * minute) return t(`${Math.round(diff / minute)} 分钟前`, `${Math.round(diff / minute)} min ago`);
        if (diff < 24 * 60 * minute) return t(`${Math.round(diff / (60 * minute))} 小时前`, `${Math.round(diff / (60 * minute))} h ago`);
        return t(`${Math.round(diff / (24 * 60 * minute))} 天前`, `${Math.round(diff / (24 * 60 * minute))} d ago`);
    };

    const jobOf = (id) => state.jobs.get(id) ?? null;

    const setJob = (id, job) => {
        if (job) state.jobs.set(id, job);
        else state.jobs.delete(id);
        paint();
    };

    /* ------------------------------------------------------------ 分类与数据合并 */

    const categoriesList = () => {
        const raw = state.catalog?.categories;
        return Array.isArray(raw) && raw.length > 0 ? raw : FALLBACK_CATEGORIES;
    };

    const knownCategoryIds = () => new Set(categoriesList().map((entry) => entry.id));

    const categoryLabel = (id) => {
        if (id === 'all') return t('全部', 'All');
        const found = categoriesList().find((entry) => entry.id === id);
        if (!found) return id === 'other' ? t('其他', 'Other') : id;
        return isZh() ? (found.label?.['zh-CN'] || found.id) : (found.label?.en || found.id);
    };

    const isHostModOn = (host) => Boolean(host && host.enabled === true && !host.sourcesOff);

    const rows = () => {
        const catalogMods = state.catalog?.mods ?? [];
        const knownCats = knownCategoryIds();
        const catalogIds = new Set();

        const list = catalogMods.map((mod) => {
            catalogIds.add(mod.id);
            const installed = state.installed.get(mod.id) ?? null;
            const host = state.host.get(mod.id) ?? null;
            const installedVersion = installed?.version ?? host?.version ?? null;
            const tier = host?.tier ?? (installed ? 'user' : null);
            const builtin = tier === 'builtin' || host?.signature?.status === 'builtin';
            const isInstalled = Boolean(installedVersion);
            const hasUpdate = isInstalled && !builtin && compareVersion(mod.version, installedVersion) > 0;
            const category = mod.category && knownCats.has(mod.category) ? mod.category : 'other';
            const uninstallable = host && typeof host.uninstallable === 'boolean'
                ? host.uninstallable
                : Boolean(installed && !builtin);

            return {
                ...mod,
                category,
                tags: Array.isArray(mod.tags) ? mod.tags : [],
                installedVersion,
                installed: isInstalled,
                enabled: isHostModOn(host),
                builtin,
                tier,
                uninstallable,
                isSelf: mod.id === SELF_MOD_ID,
                status: host?.status ?? null,
                signature: host?.signature ?? null,
                hasUpdate,
                localOnly: false,
            };
        });

        // 装在本地但官方目录里没有的模组：同样归入对应分类（mod.json 声明 / 音源归 source / 默认 other），
        // 确保已安装模组在每个分类里都能完整看到并参与批量管理。
        state.installed.forEach((installed, id) => {
            if (catalogIds.has(id)) return;
            const host = state.host.get(id) ?? null;
            const tier = host?.tier ?? 'user';
            const builtin = tier === 'builtin' || host?.signature?.status === 'builtin';
            const kind = host?.kind || installed.kind || 'standard';
            let category = 'other';
            if (installed.category && knownCats.has(installed.category)) {
                category = installed.category;
            } else if (kind === 'source' && knownCats.has('source')) {
                category = 'source';
            }
            const uninstallable = host && typeof host.uninstallable === 'boolean'
                ? host.uninstallable
                : !builtin;

            list.push({
                id,
                name: installed.name || id,
                version: installed.version || '—',
                author: installed.author || '',
                description: installed.description || t(
                    '这个模组不在官方市场里（本地安装或第三方来源），市场无法为它检查更新。',
                    'This mod is not in the official market, so updates cannot be checked.'
                ),
                origin: 'local',
                channel: 'release',
                kind,
                category,
                tags: [],
                addedAt: '',
                updatedAt: '',
                permissions: Array.isArray(installed.permissions) ? installed.permissions : [],
                experimental: Array.isArray(installed.experimental) ? installed.experimental : [],
                depends: Array.isArray(installed.depends) ? installed.depends : [],
                owners: [],
                source: installed.repository || '',
                folia: installed.folia || null,
                preview: null,
                page: null,
                download: null,
                installedVersion: installed.version || null,
                installed: true,
                enabled: isHostModOn(host),
                builtin,
                tier,
                uninstallable,
                isSelf: id === SELF_MOD_ID,
                status: host?.status ?? null,
                signature: host?.signature ?? null,
                hasUpdate: false,
                localOnly: true,
            });
        });

        const byName = (left, right) => left.name.localeCompare(right.name, isZh() ? 'zh-Hans-CN' : 'en');
        const byUpdated = (left, right) => String(right.updatedAt || '').localeCompare(String(left.updatedAt || '')) || byName(left, right);
        const installRank = (row) => {
            if (!row.installed) return 3;
            if (row.hasUpdate) return 0;
            return row.enabled ? 1 : 2;
        };

        if (state.sort === 'name') {
            return list.sort(byName);
        }
        if (state.sort === 'updated') {
            return list.sort(byUpdated);
        }
        // 默认「已装优先」：每个分类里，已安装（可更新 → 已启用 → 已停用）固定排在最前面，未安装紧随其后。
        return list.sort((left, right) => installRank(left) - installRank(right) || byName(left, right));
    };

    const searchTextOf = (row) =>
        [
            row.name,
            row.id,
            row.author,
            row.description,
            row.owners.join(' '),
            row.category,
            categoryLabel(row.category),
            (row.tags ?? []).join(' '),
        ]
            .join(' ')
            .toLowerCase();

    // 不含分类维度的过滤判断：用于同时计算顶部每个分类胶囊上的准确计数。
    const matchesBaseFilters = (row, settings, query) => {
        if (state.statusFilter === 'installed' && !row.installed) return false;
        if (state.statusFilter === 'enabled' && (!row.installed || !row.enabled)) return false;
        if (state.statusFilter === 'disabled' && (!row.installed || row.enabled)) return false;
        if (state.statusFilter === 'updates' && !row.hasUpdate) return false;

        if (state.originFilter === 'official' && row.origin !== 'official') return false;
        if (state.originFilter === 'community' && row.origin !== 'community') return false;
        if (state.originFilter === 'beta' && row.channel !== 'beta') return false;
        if (state.originFilter === 'local' && row.origin !== 'local') return false;

        // 关闭 Beta 开关时：仅隐藏未安装的 Beta（已安装的始终保留可见，避免找不到已装模组）。
        if (
            !settings.betaChannel &&
            state.originFilter !== 'beta' &&
            state.statusFilter === 'all' &&
            row.channel === 'beta' &&
            !row.installed
        ) {
            return false;
        }

        if (query && !searchTextOf(row).includes(query)) return false;
        return true;
    };

    const matchesAllFilters = (row, settings, query) => {
        if (!matchesBaseFilters(row, settings, query)) return false;
        if (state.category !== 'all' && row.category !== state.category) return false;
        return true;
    };

    const visibleRows = () => {
        const settings = readSettings();
        const query = state.query.trim().toLowerCase();
        return rows().filter((row) => matchesAllFilters(row, settings, query));
    };

    /* --------------------------------------------------------------- 刷新 */

    let loadToken = 0;

    const refresh = async ({ force = false, quiet = false } = {}) => {
        const token = ++loadToken;
        state.loading = true;
        state.error = null;
        if (!quiet) paint();

        try {
            const [catalog, installed] = await Promise.all([
                rpc('market.catalog', { force }),
                rpc('market.installed'),
            ]);
            if (token !== loadToken) return;

            if (catalog?.ok) {
                state.catalog = catalog;
                state.error = catalog.stale && catalog.error ? humanError(catalog.error) : null;
            } else if (!state.catalog) {
                state.error = humanError(catalog?.error);
            }

            if (installed?.ok) {
                const map = new Map();
                (installed.mods ?? []).forEach((mod) => {
                    map.set(mod.id, mod);
                });
                state.installed = map;
            }

            const api = bridge();
            if (api?.listMods) {
                try {
                    const answer = await api.listMods();
                    if (token !== loadToken) return;
                    const map = new Map();
                    (answer?.mods ?? []).forEach((mod) => {
                        map.set(mod.id, {
                            enabled: mod.enabled === true,
                            sourcesOff: mod.sourcesOff === true,
                            sources: Array.isArray(mod.sources) ? mod.sources : [],
                            status: mod.status ?? null,
                            version: mod.version ?? null,
                            signature: mod.signature ?? null,
                            tier: mod.tier ?? 'user',
                            kind: mod.kind ?? 'standard',
                            uninstallable: typeof mod.uninstallable === 'boolean' ? mod.uninstallable : undefined,
                        });
                    });
                    state.host = map;
                } catch (error) {
                    warn(`读取已装模组状态失败：${String(error?.message || error)}`);
                }
            }

            // 清理已经不在当前列表里的旧勾选项
            const validIds = new Set(rows().map((entry) => entry.id));
            for (const id of Array.from(state.selected)) {
                if (!validIds.has(id)) state.selected.delete(id);
            }

            const count = state.catalog?.mods?.length ?? 0;
            log(`市场 ${count} 个模组，已装 ${state.installed.size} 个，来源 ${state.catalog?.source ?? 'none'}`);
        } finally {
            if (token === loadToken) {
                state.loading = false;
                paint();
            }
        }
    };

    /* -------------------------------------------------- 单模组安装 / 启停 / 卸载 */

    const setModOn = async (row, enabled) => {
        const api = bridge();
        if (!api?.setModEnabled) {
            return { ok: false, error: 'no-bridge' };
        }
        const host = state.host.get(row.id) ?? null;
        const sources = Array.isArray(host?.sources) ? host.sources : [];
        if (sources.length > 0 && typeof api.setSourceState === 'function') {
            if (enabled && !host?.enabled) {
                const enabledAnswer = await api.setModEnabled(row.id, true);
                if (!enabledAnswer?.ok) {
                    return { ok: false, error: enabledAnswer?.error ?? 'enable-failed' };
                }
            }
            const wanted = enabled ? 'enabled' : 'disabled';
            const targets = enabled
                ? (host?.sourcesOff ? sources : [])
                : sources.filter((source) => source.state !== 'disabled');
            for (const source of targets) {
                // eslint-disable-next-line no-await-in-loop
                const answer = await api.setSourceState(source.id, wanted);
                if (!answer?.ok) {
                    return { ok: false, error: answer?.error ?? 'source-state-failed' };
                }
            }
            return { ok: true, error: null };
        }
        const answer = await api.setModEnabled(row.id, Boolean(enabled));
        return { ok: answer?.ok === true, error: answer?.error ?? null };
    };

    const uninstallOne = async (row) => {
        const api = bridge();
        if (!api?.uninstallMod) {
            return { ok: false, error: 'no-uninstall-bridge' };
        }
        const answer = await api.uninstallMod(row.id);
        return { ok: answer?.ok === true, error: answer?.error ?? null };
    };

    const install = async (row, { silentToast = false, skipRefresh = false } = {}) => {
        if (jobOf(row.id)) return { ok: false, error: 'busy' };
        if (!row.download) {
            if (!silentToast) toast(t('这个模组没有可下载的包。', 'This mod has no downloadable package.'), 'error');
            return { ok: false, error: 'no-download' };
        }

        setJob(row.id, { phase: 'download' });
        try {
            const download = await rpc('market.download', {
                id: row.id,
                url: row.download.url,
                sha256: row.download.sha256,
                version: row.version,
            });
            if (!download?.ok) {
                const message = humanError(download?.error);
                setJob(row.id, { phase: 'error', error: message });
                if (!silentToast) toast(t(`「${row.name}」下载失败：${message}`, `${row.name}: ${message}`), 'error');
                return { ok: false, error: download?.error ?? 'download-failed' };
            }

            setJob(row.id, { phase: 'install' });
            const api = bridge();
            if (!api?.installModFromZip) {
                setJob(row.id, { phase: 'error', error: humanError('no-install-bridge') });
                return { ok: false, error: 'no-install-bridge' };
            }
            const answer = await api.installModFromZip(download.path);
            if (!answer?.ok) {
                const message = humanError(answer?.error);
                setJob(row.id, { phase: 'error', error: message });
                if (!silentToast) toast(t(`「${row.name}」安装失败：${message}`, `${row.name}: ${message}`), 'error');
                return { ok: false, error: answer?.error ?? 'install-failed' };
            }

            void rpc('market.dropPackage', { path: download.path });

            setJob(row.id, { phase: 'enable' });
            const enabled = await setModOn(row, true);
            setJob(row.id, null);

            if (enabled.ok) {
                if (!silentToast) toast(t(`「${row.name}」已安装并启用`, `${row.name} installed and enabled`), 'info');
                return { ok: true, enabled: true };
            }
            if (String(enabled.error ?? '').includes('declined')) {
                if (!silentToast) toast(t(`「${row.name}」已安装，你取消了启用`, `${row.name} installed; enabling was cancelled`), 'info');
                return { ok: true, enabled: false };
            }
            if (!silentToast) {
                toast(t(`「${row.name}」已安装，启用时出错了：${humanError(enabled.error)}`, `${row.name} installed but enabling failed`), 'error');
            }
            return { ok: true, enabled: false, error: enabled.error };
        } catch (error) {
            const message = String(error?.message || error);
            setJob(row.id, { phase: 'error', error: message });
            if (!silentToast) toast(`${row.name}: ${message}`, 'error');
            return { ok: false, error: message };
        } finally {
            if (!skipRefresh) await refresh({ force: false, quiet: true });
        }
    };

    const toggleSingle = async (row, enabled) => {
        if (jobOf(row.id) || state.batchRun) return;
        if (row.isSelf && !enabled) {
            toast(t('当前正在运行「模组市场」，如需停用请前往「设置 → 模组」。', 'Cannot disable Mod Market from inside itself; use Settings → Mods.'), 'info');
            return;
        }
        setJob(row.id, { phase: enabled ? 'enable' : 'disable' });
        const answer = await setModOn(row, enabled);
        setJob(row.id, null);
        if (answer.ok) {
            toast(
                enabled ? t(`已启用「${row.name}」`, `Enabled ${row.name}`) : t(`已停用「${row.name}」`, `Disabled ${row.name}`),
                'info'
            );
        } else if (!String(answer.error ?? '').includes('declined')) {
            toast(`${row.name}: ${humanError(answer.error)}`, 'error');
        }
        await refresh({ force: false, quiet: true });
    };

    const uninstallSingle = async (row) => {
        if (jobOf(row.id) || state.batchRun) return;
        if (row.isSelf) {
            toast(t('当前正在运行「模组市场」，如需卸载请前往「设置 → 模组」。', 'Cannot uninstall Mod Market from inside itself; use Settings → Mods.'), 'info');
            return;
        }
        if (!row.uninstallable) {
            toast(humanError('uninstall-not-user-mod'), 'info');
            return;
        }
        setJob(row.id, { phase: 'uninstall' });
        const answer = await uninstallOne(row);
        setJob(row.id, null);
        if (answer.ok) {
            state.selected.delete(row.id);
            toast(t(`已卸载「${row.name}」（已移入回收站）`, `Uninstalled ${row.name} (moved to Trash)`), 'info');
            if (row.localOnly && state.detailId === row.id) closeSheet();
        } else if (!String(answer.error ?? '').includes('declined')) {
            toast(`${row.name}: ${humanError(answer.error)}`, 'error');
        }
        await refresh({ force: false, quiet: true });
    };

    const updateAll = async () => {
        if (state.batchRun) return;
        const pending = rows().filter((row) => row.hasUpdate && !jobOf(row.id));
        if (pending.length === 0) return;
        await runBatch('update', pending);
    };

    /* ------------------------------------------------------------ 批量操作引擎 */

    const batchTargets = () => {
        const map = new Map(rows().map((row) => [row.id, row]));
        const selectedRows = [];
        state.selected.forEach((id) => {
            const row = map.get(id);
            if (row) selectedRows.push(row);
        });
        const enableTargets = selectedRows.filter((row) => row.installed && !row.enabled);
        const disableTargets = selectedRows.filter((row) => row.installed && row.enabled && !row.isSelf);
        const uninstallTargets = selectedRows.filter((row) => row.installed && row.uninstallable && !row.isSelf);
        const updateTargets = selectedRows.filter((row) => row.hasUpdate && row.download);
        const installTargets = selectedRows.filter((row) => !row.installed && row.download);
        const skippedSelf = selectedRows.some((row) => row.isSelf);
        const skippedBuiltin = selectedRows.filter((row) => row.installed && !row.uninstallable && !row.isSelf).length;
        return {
            selectedRows,
            enableTargets,
            disableTargets,
            uninstallTargets,
            updateTargets,
            installTargets,
            skippedSelf,
            skippedBuiltin,
        };
    };

    const runBatch = async (kind, targets) => {
        if (state.batchRun || targets.length === 0) return;
        const kindLabel = {
            disable: t('批量停用', 'Batch disable'),
            enable: t('批量启用', 'Batch enable'),
            uninstall: t('批量卸载', 'Batch uninstall'),
            update: t('批量更新', 'Batch update'),
            install: t('批量安装', 'Batch install'),
        }[kind] || t('批量操作', 'Batch');

        state.batchRun = {
            kind,
            total: targets.length,
            current: 0,
            currentName: '',
            ok: 0,
            skipped: 0,
            failed: 0,
            cancelled: false,
        };
        paintBatchBar();

        for (let index = 0; index < targets.length; index += 1) {
            if (!state.batchRun || state.batchRun.cancelled) break;
            const row = targets[index];
            state.batchRun.current = index + 1;
            state.batchRun.currentName = row.name;
            paintBatchBar();

            let result = { ok: false, error: 'unknown' };
            try {
                if (kind === 'disable') {
                    setJob(row.id, { phase: 'disable' });
                    result = await setModOn(row, false);
                    setJob(row.id, null);
                } else if (kind === 'enable') {
                    setJob(row.id, { phase: 'enable' });
                    result = await setModOn(row, true);
                    setJob(row.id, null);
                } else if (kind === 'uninstall') {
                    setJob(row.id, { phase: 'uninstall' });
                    result = await uninstallOne(row);
                    setJob(row.id, null);
                } else if (kind === 'update' || kind === 'install') {
                    result = await install(row, { silentToast: true, skipRefresh: true });
                }
            } catch (error) {
                setJob(row.id, null);
                result = { ok: false, error: String(error?.message || error) };
            }

            if (!state.batchRun) break;
            if (result.ok) {
                state.batchRun.ok += 1;
                state.selected.delete(row.id);
            } else if (String(result.error ?? '').includes('declined')) {
                state.batchRun.skipped += 1;
            } else {
                state.batchRun.failed += 1;
            }
            paintBatchBar();
        }

        const summary = state.batchRun;
        state.batchRun = null;
        await refresh({ force: false, quiet: true });

        if (summary) {
            const parts = [t(`成功 ${summary.ok} 个`, `${summary.ok} succeeded`)];
            if (summary.skipped > 0) parts.push(t(`跳过 ${summary.skipped} 个`, `${summary.skipped} skipped`));
            if (summary.failed > 0) parts.push(t(`失败 ${summary.failed} 个`, `${summary.failed} failed`));
            if (summary.cancelled) parts.push(t('已中止剩余项', 'remaining cancelled'));
            toast(`${kindLabel}：${parts.join('，')}`, summary.failed > 0 ? 'error' : 'info');
        }
    };

    const openInBrowser = (url) => {
        if (!url) return;
        const api = window.electron;
        if (api?.openExternalUrl) {
            void api.openExternalUrl(url);
            return;
        }
        try {
            window.open(url, '_blank', 'noopener');
        } catch (error) {
            warn(`打开外部链接失败：${String(error?.message || error)}`);
        }
    };

    /* --------------------------------------------------------------- DOM 引用 */

    let root = null;
    let body = null;
    let bodyWrap = null;
    let scrollbarEl = null;
    let scrollHideTimer = 0;
    let headMeta = null;
    let headActions = null;
    let catbar = null;
    let catTrack = null;
    let catMoreBtn = null;
    let catPop = null;
    let toolbar = null;
    let batchBar = null;
    let sheetWrap = null;
    let sheetScroll = null;
    let sheetFooter = null;
    let confirmWrap = null;
    let lightbox = null;

    const permissionText = (id) => {
        const entry = PERMISSION_TEXT[id];
        if (!entry) return id;
        return isZh() ? entry.zh : entry.en;
    };

    const experimentalText = (id) => {
        const entry = EXPERIMENTAL_TEXT[id];
        if (!entry) return id;
        return isZh() ? entry.zh : entry.en;
    };

    /* ---------------------------------------------------- 顶部固定分类栏与防拥挤 */

    // 计算当前搜索/状态/来源条件下，每个分类的总数与已装数（忽略当前选中的分类本身，方便跨分类切换）。
    const computeCategoryStats = () => {
        const settings = readSettings();
        const query = state.query.trim().toLowerCase();
        const allRows = rows();
        const stats = new Map();
        const cats = categoriesList();

        stats.set('all', { total: 0, installed: 0, enabled: 0 });
        cats.forEach((entry) => stats.set(entry.id, { total: 0, installed: 0, enabled: 0 }));

        allRows.forEach((row) => {
            if (!matchesBaseFilters(row, settings, query)) return;
            const allStat = stats.get('all');
            allStat.total += 1;
            if (row.installed) allStat.installed += 1;
            if (row.installed && row.enabled) allStat.enabled += 1;

            const bucket = stats.get(row.category) ?? stats.get('other');
            if (bucket) {
                bucket.total += 1;
                if (row.installed) bucket.installed += 1;
                if (row.installed && row.enabled) bucket.enabled += 1;
            }
        });
        return stats;
    };

    const closeCatPop = () => {
        state.catPopOpen = false;
        if (catPop) catPop.hidden = true;
        if (catMoreBtn) {
            catMoreBtn.classList.remove('is-open');
            catMoreBtn.setAttribute('aria-expanded', 'false');
        }
    };

    const renderCatPop = (stats) => {
        if (!catPop) return;
        const cats = [{ id: 'all', label: { 'zh-CN': '全部', en: 'All' } }, ...categoriesList()];
        const overflowSet = new Set(state.overflowCategoryIds);
        const shownCats = state.catPopAll
            ? cats
            : cats.filter((entry) => overflowSet.has(entry.id));

        const title = state.catPopAll
            ? t(`全部分类 (${cats.length})`, `All categories (${cats.length})`)
            : t(`更多分类 (${shownCats.length})`, `More categories (${shownCats.length})`);
        const toggleLabel = state.catPopAll
            ? t('仅看折叠项', 'Overflow only')
            : t('查看全部分类', 'Show all');

        const itemsHtml = shownCats
            .map((entry) => {
                const st = stats.get(entry.id) ?? { total: 0, installed: 0, enabled: 0 };
                const active = state.category === entry.id;
                const zero = st.total === 0;
                const instPill = st.installed > 0
                    ? `<span class="mm-cat-pop-inst">${esc(t(`已装 ${st.installed}`, `${st.installed} inst`))}</span>`
                    : '';
                return (
                    `<button type="button" class="mm-cat-pop-item${active ? ' is-on' : ''}${zero ? ' is-zero' : ''}" data-cat="${esc(entry.id)}">` +
                    `<span class="mm-cat-pop-name">${esc(categoryLabel(entry.id))}</span>` +
                    instPill +
                    `<span class="mm-cat-pop-cnt">${st.total}</span>` +
                    `</button>`
                );
            })
            .join('');

        catPop.innerHTML =
            `<div class="mm-cat-pop-head">` +
            `<span>${esc(title)}</span>` +
            `<button type="button" class="mm-cat-pop-toggle" data-act="cat-pop-mode">${esc(toggleLabel)}</button>` +
            `</div>` +
            `<div class="mm-cat-pop-grid">${itemsHtml}</div>`;
    };

    /*
     * Priority+ 自适应防拥挤布局：
     *   - 宽屏时全部分类直接在一排完整展开，不出现「更多」按钮；
     *   - 较窄拥挤时，自动把放不下的分类收入右侧「更多 +N ▾」悬浮网格面板；
     *   - 若当前激活分类原本落在折叠区，自动将其提升到可见区，始终一眼知道当前所在分类。
     */
    const layoutCatbar = (precomputedStats) => {
        if (!catbar || !catTrack || !catMoreBtn) return;
        const stats = precomputedStats ?? computeCategoryStats();
        const pills = Array.from(catTrack.querySelectorAll('[data-cat]'));
        if (pills.length === 0) {
            catMoreBtn.hidden = true;
            closeCatPop();
            return;
        }

        // 先全部显出以测量各自自然宽度
        pills.forEach((pill) => {
            pill.hidden = false;
        });

        const available = Math.floor(catbar.clientWidth);
        if (available <= 0) {
            catMoreBtn.hidden = true;
            state.overflowCategoryIds = [];
            return;
        }

        const gap = 5;
        const widths = pills.map((pill) => Math.ceil(pill.getBoundingClientRect().width || pill.offsetWidth || 64));
        const totalWidth = widths.reduce((sum, w) => sum + w, 0) + gap * Math.max(0, pills.length - 1);

        if (totalWidth <= available) {
            state.overflowCategoryIds = [];
            catMoreBtn.hidden = true;
            closeCatPop();
            return;
        }

        // 拥挤了：给右侧「更多 +N ▾」按钮预留精确宽度（先填入样本文字再测量，防止首次挂载时为空宽）
        catMoreBtn.hidden = false;
        if (!catMoreBtn.textContent?.trim()) {
            catMoreBtn.innerHTML = `${esc(t('更多 +12', 'More +12'))}${SVG_CHEVRON}`;
        }
        const moreReserve = Math.max(96, Math.ceil(catMoreBtn.getBoundingClientRect().width || 0)) + 8;
        const budget = Math.max(widths[0], available - moreReserve);

        const visibleIndices = [0]; // 「全部」始终固定在最左侧第一位
        let used = widths[0];
        for (let index = 1; index < pills.length; index += 1) {
            const need = gap + widths[index];
            if (used + need <= budget) {
                visibleIndices.push(index);
                used += need;
            } else {
                break;
            }
        }

        // 选中了被折叠的分类时，将其提升到可见排（从末尾腾出空间，永不挤掉「全部」）
        const activeIndex = pills.findIndex((pill) => pill.dataset.cat === state.category);
        if (activeIndex > 0 && !visibleIndices.includes(activeIndex)) {
            const activeNeed = gap + widths[activeIndex];
            while (visibleIndices.length > 1 && used + activeNeed > budget) {
                const popped = visibleIndices.pop();
                used -= gap + widths[popped];
            }
            if (used + activeNeed <= budget || visibleIndices.length === 1) {
                visibleIndices.push(activeIndex);
            }
        }

        const visibleSet = new Set(visibleIndices);
        const overflowIds = [];
        pills.forEach((pill, index) => {
            const keep = visibleSet.has(index);
            pill.hidden = !keep;
            if (!keep && pill.dataset.cat) overflowIds.push(pill.dataset.cat);
        });

        state.overflowCategoryIds = overflowIds;
        if (overflowIds.length === 0) {
            catMoreBtn.hidden = true;
            closeCatPop();
            return;
        }

        catMoreBtn.hidden = false;
        catMoreBtn.innerHTML = `${esc(t(`更多 +${overflowIds.length}`, `More +${overflowIds.length}`))}${SVG_CHEVRON}`;
        renderCatPop(stats);
    };

    const paintCatbar = () => {
        if (!catTrack) return;
        const stats = computeCategoryStats();
        const items = [{ id: 'all', label: { 'zh-CN': '全部', en: 'All' } }, ...categoriesList()];
        catTrack.innerHTML = items
            .map((entry) => {
                const st = stats.get(entry.id) ?? { total: 0, installed: 0, enabled: 0 };
                const active = state.category === entry.id;
                const zero = st.total === 0;
                const dot = entry.id !== 'all' && st.installed > 0 ? '<span class="mm-cat-dot" aria-hidden="true"></span>' : '';
                const tip = st.installed > 0
                    ? t(
                        `${categoryLabel(entry.id)}：共 ${st.total} 个（已装 ${st.installed} 个，已启用 ${st.enabled} 个）`,
                        `${categoryLabel(entry.id)}: ${st.total} total (${st.installed} installed, ${st.enabled} enabled)`
                    )
                    : t(`${categoryLabel(entry.id)}：共 ${st.total} 个`, `${categoryLabel(entry.id)}: ${st.total} mods`);
                return (
                    `<button type="button" class="mm-cat-pill${active ? ' is-on' : ''}${zero ? ' is-zero' : ''}" ` +
                    `data-cat="${esc(entry.id)}" title="${esc(tip)}">` +
                    `${dot}<span>${esc(categoryLabel(entry.id))}</span><span class="mm-cat-cnt">${st.total}</span></button>`
                );
            })
            .join('');
        layoutCatbar(stats);
    };

    /* ----------------------------------------------------------- 批量栏渲染 */

    const paintBatchBar = () => {
        if (!batchBar) return;
        if (!state.batchMode && !state.batchRun) {
            batchBar.hidden = true;
            return;
        }
        batchBar.hidden = false;

        if (state.batchRun) {
            const run = state.batchRun;
            const pct = run.total > 0 ? Math.min(100, Math.round((run.current / run.total) * 100)) : 0;
            const kindLabel = {
                disable: t('批量停用', 'Disabling'),
                enable: t('批量启用', 'Enabling'),
                uninstall: t('批量卸载', 'Uninstalling'),
                update: t('批量更新', 'Updating'),
                install: t('批量安装', 'Installing'),
            }[run.kind] || t('执行中', 'Running');
            const detail = t(
                `正在${kindLabel} (${run.current}/${run.total})：${run.currentName}（成功 ${run.ok}${run.skipped ? ` · 跳过 ${run.skipped}` : ''}${run.failed ? ` · 失败 ${run.failed}` : ''}）`,
                `${kindLabel} (${run.current}/${run.total}): ${run.currentName} (${run.ok} ok${run.skipped ? `, ${run.skipped} skipped` : ''}${run.failed ? `, ${run.failed} failed` : ''})`
            );
            batchBar.innerHTML =
                `<div class="mm-batch-run">` +
                `<div class="mm-batch-bar"><i style="width:${pct}%"></i></div>` +
                `<span class="mm-batch-run-text">${esc(detail)}</span>` +
                `<button type="button" class="mm-btn is-small is-danger" data-act="batch-stop"${run.cancelled ? ' disabled' : ''}>` +
                `${esc(run.cancelled ? t('正在停止…', 'Stopping…') : t('停止后续', 'Stop remaining'))}</button>` +
                `</div>`;
            return;
        }

        const selectableVisible = visibleRows().filter((row) => !row.isSelf);
        const visibleInstalledCount = selectableVisible.filter((row) => row.installed).length;
        const visibleEnabledCount = selectableVisible.filter((row) => row.installed && row.enabled).length;
        const allVisSelected = selectableVisible.length > 0 && selectableVisible.every((row) => state.selected.has(row.id));
        const bt = batchTargets();
        const hasUninstallBridge = typeof bridge()?.uninstallMod === 'function';

        batchBar.innerHTML =
            `<div class="mm-batch-left">` +
            `<span class="mm-batch-count">${esc(t(`已选 ${bt.selectedRows.length} 项`, `${bt.selectedRows.length} selected`))}</span>` +
            `<button type="button" class="mm-btn is-small" data-act="sel-all-visible"${selectableVisible.length === 0 ? ' disabled' : ''}>` +
            `${esc(allVisSelected ? t('取消全选当前', 'Deselect visible') : t('全选当前', 'Select visible'))}</button>` +
            `<button type="button" class="mm-btn is-small" data-act="sel-installed"${visibleInstalledCount === 0 ? ' disabled' : ''} title="${esc(t('选中当前列表中的全部已安装模组', 'Select all installed mods in the current list'))}">${esc(t(`选当前已装 (${visibleInstalledCount})`, `Installed (${visibleInstalledCount})`))}</button>` +
            `<button type="button" class="mm-btn is-small" data-act="sel-enabled"${visibleEnabledCount === 0 ? ' disabled' : ''} title="${esc(t('选中当前列表中的全部已启用模组', 'Select all enabled mods in the current list'))}">${esc(t(`选当前已启 (${visibleEnabledCount})`, `Enabled (${visibleEnabledCount})`))}</button>` +
            `<button type="button" class="mm-btn is-small is-ghost" data-act="sel-clear"${bt.selectedRows.length === 0 ? ' disabled' : ''}>${esc(t('清空', 'Clear'))}</button>` +
            `</div>` +
            `<div class="mm-batch-right">` +
            `<button type="button" class="mm-btn is-small" data-act="batch-enable"${bt.enableTargets.length === 0 ? ' disabled' : ''}>` +
            `${esc(t(`批量启用 (${bt.enableTargets.length})`, `Enable (${bt.enableTargets.length})`))}</button>` +
            `<button type="button" class="mm-btn is-small" data-act="batch-disable"${bt.disableTargets.length === 0 ? ' disabled' : ''}>` +
            `${esc(t(`批量停用 (${bt.disableTargets.length})`, `Disable (${bt.disableTargets.length})`))}</button>` +
            (bt.updateTargets.length > 0
                ? `<button type="button" class="mm-btn is-small is-primary" data-act="batch-update">` +
                  `${esc(t(`批量更新 (${bt.updateTargets.length})`, `Update (${bt.updateTargets.length})`))}</button>`
                : '') +
            (bt.installTargets.length > 0
                ? `<button type="button" class="mm-btn is-small is-primary" data-act="batch-install">` +
                  `${esc(t(`批量安装 (${bt.installTargets.length})`, `Install (${bt.installTargets.length})`))}</button>`
                : '') +
            `<button type="button" class="mm-btn is-small is-danger" data-act="batch-uninstall"` +
            `${bt.uninstallTargets.length === 0 || !hasUninstallBridge ? ' disabled' : ''}` +
            ` title="${esc(hasUninstallBridge ? t('移入系统回收站，保留配置数据', 'Moves to Trash; keeps mod data') : humanError('no-uninstall-bridge'))}">` +
            `${SVG_TRASH}${esc(t(`批量卸载 (${bt.uninstallTargets.length})`, `Uninstall (${bt.uninstallTargets.length})`))}</button>` +
            `<button type="button" class="mm-btn is-small is-ghost" data-act="toggle-batch">${esc(t('完成', 'Done'))}</button>` +
            `</div>`;
    };

    /* ----------------------------------------------------------- 批量卸载确认弹窗 */

    const openUninstallConfirm = (bt) => {
        if (!confirmWrap || bt.uninstallTargets.length === 0) return;
        state.confirmUninstall = {
            targets: bt.uninstallTargets,
            skippedSelf: bt.skippedSelf,
            skippedBuiltin: bt.skippedBuiltin,
        };
        const listHtml = bt.uninstallTargets
            .map((row) => `<span class="mm-pill">${esc(row.name)} <em>v${esc(row.installedVersion || row.version)}</em></span>`)
            .join('');
        const notes = [];
        if (bt.skippedSelf) {
            notes.push(t('已自动跳过「模组市场」自身，避免批量中途中断。', 'Mod Market itself is skipped automatically.'));
        }
        if (bt.skippedBuiltin > 0) {
            notes.push(t(`已跳过 ${bt.skippedBuiltin} 个内置模组（内置模组仅可停用，不可卸载）。`, `Skipped ${bt.skippedBuiltin} built-in mod(s) that cannot be uninstalled.`));
        }

        confirmWrap.innerHTML =
            `<div class="mm-confirm-backdrop" data-act="confirm-cancel"></div>` +
            `<section class="mm-confirm" role="alertdialog" aria-modal="true">` +
            `<div class="mm-confirm-head"><span class="mm-confirm-ico">${SVG_TRASH}</span>` +
            `<span>${esc(t(`确认批量卸载 ${bt.uninstallTargets.length} 个模组？`, `Uninstall ${bt.uninstallTargets.length} mods?`))}</span></div>` +
            `<div class="mm-confirm-desc">${esc(
                t(
                    '模组文件夹会被移入系统回收站（而非永久删除），模组保存的数据与设置会保留。Folia 宿主会对每个模组弹出一次原生安全确认窗口，过程中可随时点击「停止后续」。',
                    'Each mod folder will be moved to the Trash while keeping saved data. Folia will show its native confirmation dialog per mod; you can stop remaining items anytime.'
                )
            )}</div>` +
            `<div class="mm-confirm-list">${listHtml}</div>` +
            (notes.length > 0 ? `<div class="mm-confirm-note">${esc(notes.join(' '))}</div>` : '') +
            `<div class="mm-confirm-foot">` +
            `<button type="button" class="mm-btn" data-act="confirm-cancel">${esc(t('取消', 'Cancel'))}</button>` +
            `<button type="button" class="mm-btn is-danger-solid" data-act="confirm-uninstall-go">` +
            `${SVG_TRASH}${esc(t(`开始卸载 (${bt.uninstallTargets.length})`, `Uninstall (${bt.uninstallTargets.length})`))}</button>` +
            `</div></section>`;

        confirmWrap.hidden = false;
        root?.classList.add('is-confirm-open');
        void confirmWrap.offsetWidth;
        confirmWrap.classList.add('is-open');
    };

    const closeUninstallConfirm = () => {
        if (!confirmWrap || confirmWrap.hidden) return;
        state.confirmUninstall = null;
        confirmWrap.classList.remove('is-open');
        root?.classList.remove('is-confirm-open');
        window.setTimeout(() => {
            if (confirmWrap && !confirmWrap.classList.contains('is-open')) {
                confirmWrap.hidden = true;
            }
        }, 180);
    };

    /* ----------------------------------------------------------- 卡片与列表绘制 */

    const badgesOf = (row) => {
        const badges = [];
        if (row.channel === 'beta') {
            badges.push(`<span class="mm-tag is-beta">Beta</span>`);
        } else if (row.origin === 'official') {
            badges.push(`<span class="mm-tag is-official">${esc(t('官方', 'Official'))}</span>`);
        } else if (row.origin === 'community') {
            badges.push(`<span class="mm-tag">${esc(t('社区', 'Community'))}</span>`);
        } else {
            badges.push(`<span class="mm-tag">${esc(t('本地', 'Local'))}</span>`);
        }
        badges.push(`<span class="mm-tag is-cat">${esc(categoryLabel(row.category))}</span>`);
        if (row.hasUpdate) {
            badges.push(`<span class="mm-tag is-update">${esc(t('可更新', 'Update'))}</span>`);
        } else if (row.installed) {
            badges.push(
                row.enabled
                    ? `<span class="mm-tag is-enabled">${esc(t('已启用', 'Enabled'))}</span>`
                    : `<span class="mm-tag is-disabled">${esc(t('已停用', 'Disabled'))}</span>`
            );
        }
        return badges.join('');
    };

    const listBadgesOf = (row) => {
        const pills = [];
        if (row.channel === 'beta') pills.push(`<span class="mm-pill is-beta">Beta</span>`);
        else if (row.origin === 'official') pills.push(`<span class="mm-pill is-official">${esc(t('官方', 'Official'))}</span>`);
        else if (row.origin === 'local') pills.push(`<span class="mm-pill">${esc(t('本地', 'Local'))}</span>`);
        pills.push(`<span class="mm-pill">${esc(categoryLabel(row.category))}</span>`);
        if (row.hasUpdate) {
            pills.push(`<span class="mm-pill is-update">${esc(t('可更新', 'Update'))}</span>`);
        } else if (row.installed) {
            pills.push(
                row.enabled
                    ? `<span class="mm-pill is-enabled">${esc(t('已启用', 'Enabled'))}</span>`
                    : `<span class="mm-pill is-disabled">${esc(t('已停用', 'Disabled'))}</span>`
            );
        }
        return pills.join('');
    };

    const thumbHtml = (row, settings) => {
        if (settings.showPreview && row.preview?.url) {
            return `<div class="mm-thumb"><img data-src="${esc(row.preview.url)}" alt="" decoding="async" referrerpolicy="no-referrer" data-thumb><div class="mm-card-badges">${badgesOf(row)}</div></div>`;
        }
        return `<div class="mm-thumb"><div class="mm-ph">${esc(String(row.name || row.id).slice(0, 2))}</div><div class="mm-card-badges">${badgesOf(row)}</div></div>`;
    };

    const cardAction = (row) => {
        const job = jobOf(row.id);
        if (job && job.phase !== 'error') {
            const label = {
                download: t('下载中…', 'Downloading…'),
                install: t('安装中…', 'Installing…'),
                disable: t('停用中…', 'Disabling…'),
                uninstall: t('卸载中…', 'Uninstalling…'),
                enable: t('等待确认…', 'Waiting…'),
            }[job.phase] || t('处理中…', 'Working…');
            return `<button type="button" class="mm-btn is-small" disabled>${esc(label)}</button>`;
        }

        const retry = job?.phase === 'error';
        if (retry) {
            const act = row.hasUpdate || !row.installed ? 'install' : 'enable';
            return `<button type="button" class="mm-btn is-small is-primary" data-act="${act}" data-id="${esc(row.id)}">${esc(t('重试', 'Retry'))}</button>`;
        }

        const parts = [];
        const canUninstall = row.installed && row.uninstallable && !row.isSelf && typeof bridge()?.uninstallMod === 'function';

        if (row.hasUpdate) {
            parts.push(
                `<button type="button" class="mm-btn is-small is-primary" data-act="install" data-id="${esc(row.id)}">${esc(t('更新', 'Update'))}</button>`
            );
        } else if (row.installed) {
            if (row.isSelf) {
                parts.push(
                    `<button type="button" class="mm-btn is-small" disabled title="${esc(t('当前正在运行此模组', 'Currently running this mod'))}">${esc(t('运行中', 'Active'))}</button>`
                );
            } else if (row.enabled) {
                parts.push(
                    `<button type="button" class="mm-btn is-small is-outline" data-act="disable" data-id="${esc(row.id)}">${esc(t('停用', 'Disable'))}</button>`
                );
            } else {
                parts.push(
                    `<button type="button" class="mm-btn is-small is-primary" data-act="enable" data-id="${esc(row.id)}">${esc(t('启用', 'Enable'))}</button>`
                );
            }
        } else if (row.download) {
            parts.push(
                `<button type="button" class="mm-btn is-small is-primary" data-act="install" data-id="${esc(row.id)}">${esc(t('安装', 'Install'))}</button>`
            );
        } else {
            parts.push(`<button type="button" class="mm-btn is-small" disabled>${esc(t('市场外', 'Not in market'))}</button>`);
        }

        if (canUninstall && !state.batchMode) {
            parts.push(
                `<button type="button" class="mm-btn is-icon is-icon-danger" data-act="uninstall" data-id="${esc(row.id)}" ` +
                `title="${esc(t('卸载模组（移入回收站）', 'Uninstall mod (move to Trash)'))}" aria-label="${esc(t('卸载', 'Uninstall'))}">${SVG_TRASH}</button>`
            );
        }

        return parts.join('');
    };

    const cardHtml = (row, settings) => {
        const job = jobOf(row.id);
        const permCount = row.permissions.length;
        const permHint = permCount === 0
            ? t('无需权限', 'No permissions')
            : t(`${permCount} 项权限`, `${permCount} perms`);
        const jobRow = job
            ? job.phase === 'error'
                ? `<div class="mm-job is-err">${esc(job.error || t('出错了', 'Failed'))}</div>`
                : `<div class="mm-progress"><i></i></div><div class="mm-job">${esc(
                    job.phase === 'download' ? t('正在下载并核对哈希…', 'Downloading and verifying…')
                        : job.phase === 'install' ? t('交给宿主安装…', 'Installing…')
                            : job.phase === 'disable' ? t('正在停用…', 'Disabling…')
                                : job.phase === 'uninstall' ? t('等待宿主确认卸载…', 'Waiting for uninstall dialog…')
                                    : t('等待宿主确认窗口…', 'Waiting for host dialog…')
                )}</div>`
            : '';

        const selected = state.batchMode && state.selected.has(row.id);
        const batchMarker = state.batchMode
            ? row.isSelf
                ? `<span class="mm-check-self" title="${esc(t('批量操作将自动跳过模组市场自身', 'Mod Market itself is skipped in batch actions'))}">${esc(t('当前', 'Self'))}</span>`
                : `<span class="mm-check" aria-hidden="true">${SVG_CHECK}</span>`
            : '';

        return (
            `<article class="mm-card${selected ? ' is-selected' : ''}" data-card="${esc(row.id)}" ` +
            `data-origin="${esc(row.origin)}" data-channel="${esc(row.channel)}" ` +
            `data-category="${esc(row.category)}" data-installed="${row.installed ? '1' : '0'}" ` +
            `data-enabled="${row.installed && row.enabled ? '1' : '0'}" data-update="${row.hasUpdate ? '1' : '0'}">` +
            batchMarker +
            thumbHtml(row, settings) +
            `<div class="mm-card-main">` +
            `<div class="mm-card-name"><span class="mm-card-name-txt">${esc(row.name)}</span>` +
            `<span class="mm-ver">v${esc(row.version)}</span>` +
            `<span class="mm-list-badges">${listBadgesOf(row)}</span></div>` +
            `<div class="mm-card-by">${esc(row.author || t('未署名', 'unattributed'))}${
                row.installedVersion && row.installedVersion !== row.version
                    ? ` · ${esc(t(`已装 v${row.installedVersion}`, `installed v${row.installedVersion}`))}`
                    : ''
            }</div>` +
            `<p class="mm-card-desc">${esc(row.description)}</p>` +
            `</div>` +
            jobRow +
            `<div class="mm-card-foot">` +
            `<span class="mm-perm-dot">${esc(permHint)}${row.download && row.download.size ? ` · ${esc(formatSize(row.download.size))}` : ''}</span>` +
            `<div class="mm-card-foot-acts">` +
            `<button type="button" class="mm-btn is-small is-ghost" data-act="detail" data-id="${esc(row.id)}">${esc(t('详情', 'Details'))}</button>` +
            cardAction(row) +
            `</div></div></article>`
        );
    };

    const retryHtml = () => {
        const busy = state.loading;
        const reason = state.error || t('检查一下网络或代理，然后重试。', 'Check your network or proxy, then retry.');
        return (
            `<div class="mm-retry">` +
            `<div class="mm-retry-icon">${SVG_WARN}</div>` +
            `<div class="mm-retry-title">${esc(t('没能连上模组市场', 'Could not reach the market'))}</div>` +
            `<div class="mm-retry-text">${esc(reason)}</div>` +
            `<div class="mm-retry-actions">` +
            `<button type="button" class="mm-btn is-primary" data-act="retry"${busy ? ' disabled' : ''}>` +
            `${busy ? esc(t('正在重试…', 'Retrying…')) : esc(t('重试', 'Retry'))}</button>` +
            `<button type="button" class="mm-btn is-outline" data-act="external" data-url="${esc(CATALOG_ORIGIN)}">` +
            `${esc(t('在浏览器打开官方站', 'Open the official site'))}</button>` +
            `</div></div>`
        );
    };

    const searchIndex = new Map();

    const listHtml = () => {
        const settings = readSettings();

        if (!state.catalog) {
            if (state.loading) {
                return `<div class="mm-state">${esc(t('正在读取官方模组市场…', 'Loading the official market…'))}</div>`;
            }
            return retryHtml();
        }

        const list = rows();
        searchIndex.clear();
        list.forEach((row) => searchIndex.set(row.id, searchTextOf(row)));

        const updates = list.filter((row) => row.hasUpdate);
        const banners = [];
        if (state.catalog.stale) {
            banners.push(
                `<div class="mm-banner is-warn">${esc(
                    t(
                        `当前显示的是 ${relativeTime(state.catalog.fetchedAt)}的缓存，没能连上官方站`,
                        `Showing a cache from ${relativeTime(state.catalog.fetchedAt)}; the market is unreachable`
                    )
                )}<button type="button" class="mm-btn is-small" data-act="refresh">${esc(t('重新读取', 'Retry'))}</button></div>`
            );
        }
        if (updates.length > 0 && !state.batchMode) {
            banners.push(
                `<div class="mm-banner">${esc(t(`${updates.length} 个模组有新版本`, `${updates.length} updates available`))}` +
                `<button type="button" class="mm-btn is-small" data-act="update-all">${esc(t('全部更新', 'Update all'))}</button></div>`
            );
        }

        return (
            banners.join('') +
            `<div class="mm-grid${state.view === 'list' ? ' is-list' : ''}">${list.map((row) => cardHtml(row, settings)).join('')}</div>` +
            `<div class="mm-empty is-hidden" data-empty></div>`
        );
    };

    const applyFilter = ({ updateCategories = true } = {}) => {
        if (!body) return;
        const settings = readSettings();
        const query = state.query.trim().toLowerCase();
        let shown = 0;

        body.querySelectorAll('[data-card]').forEach((card) => {
            const data = card.dataset;
            const installed = data.installed === '1';
            const enabled = data.enabled === '1';
            const hasUpdate = data.update === '1';

            let visible = true;
            if (state.category !== 'all' && data.category !== state.category) visible = false;

            if (visible) {
                if (state.statusFilter === 'installed') visible = installed;
                else if (state.statusFilter === 'enabled') visible = installed && enabled;
                else if (state.statusFilter === 'disabled') visible = installed && !enabled;
                else if (state.statusFilter === 'updates') visible = hasUpdate;
            }

            if (visible) {
                if (state.originFilter === 'official') visible = data.origin === 'official';
                else if (state.originFilter === 'community') visible = data.origin === 'community';
                else if (state.originFilter === 'beta') visible = data.channel === 'beta';
                else if (state.originFilter === 'local') visible = data.origin === 'local';
                else if (!settings.betaChannel && state.statusFilter === 'all' && data.channel === 'beta' && !installed) {
                    visible = false;
                }
            }

            if (visible && query) {
                const text = searchIndex.get(data.card) ?? '';
                visible = text.includes(query);
            }

            card.classList.toggle('is-hidden', !visible);
            if (visible) shown += 1;
        });

        const empty = body.querySelector('[data-empty]');
        if (empty) {
            empty.textContent = query
                ? t('没有匹配的模组，换个关键词或切换分类试试。', 'No mods match that search.')
                : t('当前分类与筛选条件下没有模组。', 'No mods under this category and filter.');
            empty.classList.toggle('is-hidden', shown > 0);
        }

        if (updateCategories) paintCatbar();
        if (state.batchMode) paintBatchBar();
        syncScrollbar();
        queueThumbCheck();
    };

    /* --------------------------------------------------------- 详情卡片 */

    const coverUrlOf = (row) => (readSettings().showPreview && row.preview?.url ? row.preview.url : '');

    const channelPill = (row) => {
        if (row.channel === 'beta') return `<span class="mm-pill is-beta">Beta</span>`;
        if (row.origin === 'official') return `<span class="mm-pill is-official">${esc(t('官方', 'Official'))}</span>`;
        if (row.origin === 'community') return `<span class="mm-pill">${esc(t('社区', 'Community'))}</span>`;
        return `<span class="mm-pill">${esc(t('本地', 'Local'))}</span>`;
    };

    const signedAtOf = (row) => row.signedAt || row.signature?.signedAt || '';

    const sheetActionHtml = (row) => {
        const job = jobOf(row.id);
        if (job && job.phase !== 'error') {
            const label = {
                download: t('下载中…', 'Downloading…'),
                install: t('安装中…', 'Installing…'),
                disable: t('停用中…', 'Disabling…'),
                uninstall: t('卸载中…', 'Uninstalling…'),
                enable: t('等待确认…', 'Waiting…'),
            }[job.phase] || t('处理中…', 'Working…');
            return `<div class="mm-sheet-footer-row"><button type="button" class="mm-btn is-primary" disabled>${esc(label)}</button></div>`;
        }
        if (job?.phase === 'error') {
            const act = row.hasUpdate || !row.installed ? 'install' : 'enable';
            return `<div class="mm-sheet-footer-row"><button type="button" class="mm-btn is-primary" data-act="${act}" data-id="${esc(row.id)}">${esc(t('重试', 'Retry'))}</button></div>`;
        }

        const buttons = [];
        const canUninstall = row.installed && row.uninstallable && !row.isSelf && typeof bridge()?.uninstallMod === 'function';

        if (row.hasUpdate) {
            buttons.push(
                `<button type="button" class="mm-btn is-primary" data-act="install" data-id="${esc(row.id)}">${esc(
                    t(`更新到 v${row.version}`, `Update to v${row.version}`)
                )}</button>`
            );
        }

        if (row.installed) {
            if (row.isSelf) {
                buttons.push(
                    `<button type="button" class="mm-btn" disabled>${esc(t('当前正在运行（请在设置 → 模组管理）', 'Running (manage in Settings → Mods)'))}</button>`
                );
            } else if (row.enabled) {
                buttons.push(
                    `<button type="button" class="mm-btn is-outline${row.hasUpdate ? ' is-compact' : ''}" data-act="disable" data-id="${esc(row.id)}">${esc(t('停用', 'Disable'))}</button>`
                );
            } else {
                buttons.push(
                    `<button type="button" class="mm-btn${row.hasUpdate ? ' is-outline is-compact' : ' is-primary'}" data-act="enable" data-id="${esc(row.id)}">${esc(t('启用', 'Enable'))}</button>`
                );
            }
            if (canUninstall) {
                buttons.push(
                    `<button type="button" class="mm-btn is-danger is-compact" data-act="uninstall" data-id="${esc(row.id)}">${SVG_TRASH}${esc(t('卸载', 'Uninstall'))}</button>`
                );
            } else if (row.localOnly && !row.isSelf) {
                buttons.push(
                    `<button type="button" class="mm-btn is-compact" data-act="open-dir">${esc(t('打开目录', 'Open folder'))}</button>`
                );
            }
        } else if (row.download) {
            buttons.push(
                `<button type="button" class="mm-btn is-primary" data-act="install" data-id="${esc(row.id)}">${esc(t('安装', 'Install'))}</button>`
            );
        } else {
            buttons.push(`<button type="button" class="mm-btn" data-act="open-dir">${esc(t('打开模组目录', 'Open mods folder'))}</button>`);
        }

        return `<div class="mm-sheet-footer-row">${buttons.join('')}</div>`;
    };

    const sheetContentHtml = (row) => {
        const cover = coverUrlOf(row);
        const coverHtml = cover
            ? `<div class="mm-sheet-cover is-zoomable" data-act="zoom" data-url="${esc(cover)}" title="${esc(t('点击放大', 'Click to enlarge'))}">` +
              `<img src="${esc(cover)}" alt="" referrerpolicy="no-referrer" data-thumb>` +
              `<span class="mm-zoom">${SVG_ZOOM}${esc(t('点击放大', 'Enlarge'))}</span></div>`
            : `<div class="mm-sheet-cover"><div class="mm-ph">${esc(String(row.name || row.id).slice(0, 2))}</div></div>`;

        const meta = [
            `<span><i>${esc(t('分类', 'Category'))}</i>${esc(categoryLabel(row.category))}</span>`,
            `<span><i>${esc(t('来源', 'From'))}</i>${esc(
                row.origin === 'official' ? t('官方', 'Official') : row.origin === 'community' ? t('社区', 'Community') : t('本地', 'Local')
            )}</span>`,
            `<span><i>${esc(t('作者', 'Author'))}</i>${esc(row.author || t('未署名', 'unattributed'))}</span>`,
        ];
        if (row.owners.length > 0) {
            meta.push(`<span><i>${esc(t('维护者', 'Maintainer'))}</i>${esc(row.owners.join('、'))}</span>`);
        }
        if (row.download?.size) {
            meta.push(`<span><i>${esc(t('大小', 'Size'))}</i>${esc(formatSize(row.download.size))}</span>`);
        }
        if (signedAtOf(row)) {
            meta.push(`<span><i>${esc(t('签名于', 'Signed'))}</i>${esc(formatTime(signedAtOf(row)))}</span>`);
        }

        const links = [];
        if (row.source) {
            links.push(`<button type="button" class="mm-link-btn" data-act="external" data-url="${esc(row.source)}">${SVG_SOURCE}${esc(t('源码仓库', 'Source'))}</button>`);
        }
        if (row.page) {
            links.push(`<button type="button" class="mm-link-btn" data-act="external" data-url="${esc(row.page)}">${SVG_GLOBE}${esc(t('官网页面', 'Official page'))}</button>`);
        }
        if (row.download) {
            links.push(`<button type="button" class="mm-link-btn" data-act="external" data-url="${esc(row.download.url)}">${SVG_DOWNLOAD}${esc(t('直接下载 zip', 'Download zip'))}</button>`);
        }

        const expanded = state.expanded.has(row.id);
        const descHtml =
            `<div class="mm-block"><h4>${esc(t('功能简介', 'About'))}</h4>` +
            `<div class="mm-desc${expanded ? '' : ' is-clamp'}" data-desc>${esc(String(row.description).trim())}</div>` +
            `<button type="button" class="mm-expand" data-act="expand" data-id="${esc(row.id)}" hidden>` +
            `${esc(expanded ? t('收起', 'Show less') : t('展开全部', 'Show more'))}${SVG_CHEVRON}</button>` +
            `</div>`;

        const facts = [];
        facts.push([t('分类', 'Category'), `<span class="mm-pill">${esc(categoryLabel(row.category))}</span>`]);
        if (row.folia) facts.push([t('兼容 Folia', 'Needs Folia'), `<code>${esc(row.folia)}</code>`]);
        if (row.depends.length > 0) facts.push([t('依赖', 'Depends'), esc(row.depends.join('、'))]);
        if (row.experimental.length > 0) {
            facts.push([
                t('实验接口', 'Experimental'),
                row.experimental.map((id) => `<span class="mm-pill" title="${esc(experimentalText(id))}">${esc(id)}</span>`).join(' '),
            ]);
        }
        if (row.installedVersion) {
            facts.push([
                t('已安装', 'Installed'),
                esc(`v${row.installedVersion}${row.enabled ? t(' · 已启用', ' · enabled') : t(' · 已停用', ' · disabled')}`),
            ]);
        }
        if (row.updatedAt) {
            facts.push([t('更新日期', 'Updated'), esc(row.updatedAt)]);
        }
        const keyLabel = row.signature?.keyLabel
            ? `${row.signature.keyLabel}${row.signature.status ? ` · ${row.signature.status}` : ''}`
            : row.keyLabel || t('未签名', 'Unsigned');
        facts.push([t('签名密钥', 'Signing key'), esc(keyLabel)]);
        if (row.download?.sha256) facts.push([t('包哈希', 'SHA-256'), `<code>${esc(row.download.sha256)}</code>`]);

        const factsHtml =
            `<div class="mm-block"><h4>${esc(t('其他信息', 'Details'))}</h4><dl class="mm-kv">` +
            facts.map(([key, value]) => `<dt>${esc(key)}</dt><dd>${value}</dd>`).join('') +
            `</dl></div>`;

        const permsHtml = row.permissions.length === 0
            ? `<div class="mm-block"><h4>${esc(t('权限', 'Permissions'))}</h4>` +
              `<div class="mm-list"><div><em>${esc(t('不需要任何权限', 'No permissions'))}</em></div></div></div>`
            : `<div class="mm-block"><h4>${esc(t('权限', 'Permissions'))}</h4><div class="mm-list">${row.permissions
                .map((id) => `<div><span class="mm-pill">${esc(id)}</span><span>${esc(permissionText(id))}</span></div>`)
                .join('')}</div></div>`;

        return (
            coverHtml +
            `<div class="mm-sheet-body">` +
            `<div class="mm-sheet-title">${esc(row.name)}<span class="mm-ver">v${esc(row.version)}</span>` +
            channelPill(row) +
            `<span class="mm-pill">${esc(categoryLabel(row.category))}</span>` +
            (row.hasUpdate ? `<span class="mm-pill is-update">${esc(t('可更新', 'Update'))}</span>` : '') +
            (row.installed && !row.hasUpdate
                ? row.enabled
                    ? `<span class="mm-pill is-enabled">${esc(t('已启用', 'Enabled'))}</span>`
                    : `<span class="mm-pill is-disabled">${esc(t('已停用', 'Disabled'))}</span>`
                : '') +
            `</div>` +
            `<div class="mm-sheet-meta">${meta.join('')}</div>` +
            (links.length > 0 ? `<div class="mm-linkrow">${links.join('')}</div>` : '') +
            descHtml +
            factsHtml +
            permsHtml +
            `</div>`
        );
    };

    const sheetFooterHtml = (row) => {
        const job = jobOf(row.id);
        const error = job?.phase === 'error' ? `<div class="mm-err">${esc(job.error || '')}</div>` : '';
        return error + sheetActionHtml(row);
    };

    const measureDesc = (row) => {
        const desc = sheetScroll?.querySelector('[data-desc]');
        const button = sheetScroll?.querySelector('.mm-expand');
        if (!desc || !button) return;
        if (state.expanded.has(row.id)) {
            button.hidden = false;
            return;
        }
        const clamped = desc.clientHeight;
        desc.classList.remove('is-clamp');
        const full = desc.scrollHeight;
        desc.classList.add('is-clamp');
        if (!clamped) {
            button.hidden = true;
            return;
        }
        const lineHeight = parseFloat(window.getComputedStyle(desc).lineHeight) || 22;
        const lines = Math.max(1, Math.round(full / lineHeight));
        button.hidden = lines <= 6;
    };

    const paintSheet = () => {
        if (!sheetWrap || !sheetScroll || sheetWrap.hidden) return;
        const row = rows().find((entry) => entry.id === state.detailId);
        if (!row) {
            closeSheet();
            return;
        }
        const top = sheetScroll.scrollTop;
        sheetScroll.innerHTML = sheetContentHtml(row);
        if (sheetFooter) sheetFooter.innerHTML = sheetFooterHtml(row);
        sheetScroll.scrollTop = top;
        bindThumbs(sheetScroll);
        measureDesc(row);
    };

    const openSheet = (id) => {
        if (!sheetWrap) return;
        const alreadyOpen = !sheetWrap.hidden && sheetWrap.classList.contains('is-open');
        state.detailId = id;
        state.expanded.delete(id);
        if (!alreadyOpen) {
            sheetWrap.hidden = false;
            root?.classList.add('is-sheet-open');
            measureSafeBottom();
            void sheetWrap.offsetWidth;
        }
        paintSheet();
        sheetScroll.scrollTop = 0;
        if (!alreadyOpen) sheetWrap.classList.add('is-open');
    };

    const closeSheet = () => {
        if (!sheetWrap || sheetWrap.hidden) return;
        closeLightbox();
        sheetWrap.classList.remove('is-open');
        window.setTimeout(() => {
            if (sheetWrap && !sheetWrap.classList.contains('is-open')) {
                sheetWrap.hidden = true;
                state.detailId = null;
                root?.classList.remove('is-sheet-open');
            }
        }, 340);
    };

    /* ------------------------------------------------ 封面放大（可缩放） */

    let lbScale = 1;
    let lbX = 0;
    let lbY = 0;
    let lbDrag = null;

    const lbImage = () => (lightbox ? lightbox.querySelector('img') : null);

    const applyLightboxTransform = () => {
        const image = lbImage();
        if (!image) return;
        image.style.transform = `translate(${lbX}px, ${lbY}px) scale(${lbScale})`;
        lightbox.classList.toggle('is-zoomed', lbScale > 1.001);
        const hint = lightbox.querySelector('.mm-lb-hint');
        if (hint) {
            hint.textContent = lbScale > 1.001
                ? t('滚轮缩放 · 拖动移动 · 双击还原', 'Scroll to zoom · drag to pan · double-click to reset')
                : t('滚轮缩放 · 点图片外关闭', 'Scroll to zoom · click outside to close');
        }
    };

    const resetLightboxZoom = () => {
        lbScale = 1;
        lbX = 0;
        lbY = 0;
        lbDrag = null;
        lightbox?.classList.remove('is-dragging');
        applyLightboxTransform();
    };

    const clampLightboxPan = () => {
        const image = lbImage();
        if (!image) return;
        const maxX = (image.clientWidth * (lbScale - 1)) / 2 + 12;
        const maxY = (image.clientHeight * (lbScale - 1)) / 2 + 12;
        lbX = Math.min(maxX, Math.max(-maxX, lbX));
        lbY = Math.min(maxY, Math.max(-maxY, lbY));
    };

    const onLightboxWheel = (event) => {
        if (!lightbox?.classList.contains('is-open')) return;
        const image = lbImage();
        if (!image) return;
        event.preventDefault();
        const factor = Math.exp(-event.deltaY * 0.0016);
        const next = Math.min(5, Math.max(1, lbScale * factor));
        if (Math.abs(next - lbScale) < 0.0005) return;
        const rect = image.getBoundingClientRect();
        const dx = event.clientX - (rect.left + rect.width / 2);
        const dy = event.clientY - (rect.top + rect.height / 2);
        const ratio = next / lbScale;
        lbX = dx - (dx - lbX) * ratio;
        lbY = dy - (dy - lbY) * ratio;
        lbScale = next;
        if (lbScale <= 1.001) {
            lbScale = 1;
            lbX = 0;
            lbY = 0;
        }
        clampLightboxPan();
        applyLightboxTransform();
    };

    const onLightboxPointerDown = (event) => {
        if (!lightbox?.classList.contains('is-open') || lbScale <= 1.001) return;
        if (event.button !== 0) return;
        lbDrag = { x: event.clientX, y: event.clientY, ox: lbX, oy: lbY, moved: 0 };
        lightbox.classList.add('is-dragging');
        try {
            lightbox.setPointerCapture(event.pointerId);
        } catch (_) {}
    };

    const onLightboxPointerMove = (event) => {
        if (!lbDrag) return;
        const dx = event.clientX - lbDrag.x;
        const dy = event.clientY - lbDrag.y;
        lbX = lbDrag.ox + dx;
        lbY = lbDrag.oy + dy;
        lbDrag.moved = Math.max(lbDrag.moved, Math.abs(dx) + Math.abs(dy));
        clampLightboxPan();
        applyLightboxTransform();
    };

    const onLightboxPointerUp = (event) => {
        if (!lbDrag) return;
        const moved = lbDrag.moved;
        lbDrag = null;
        lightbox.classList.remove('is-dragging');
        try {
            lightbox.releasePointerCapture(event.pointerId);
        } catch (_) {}
        if (moved > 6) lightbox.dataset.suppressClick = '1';
    };

    const onLightboxDoubleClick = (event) => {
        if (!lightbox?.classList.contains('is-open')) return;
        event.preventDefault();
        if (lbScale > 1.001) {
            resetLightboxZoom();
            return;
        }
        lbScale = 2.4;
        lbX = 0;
        lbY = 0;
        applyLightboxTransform();
    };

    const openLightbox = (url) => {
        if (!lightbox || !url) return;
        const image = lbImage();
        if (image) {
            image.src = url;
            image.alt = '';
        }
        resetLightboxZoom();
        lightbox.classList.add('is-open');
    };

    const closeLightbox = () => {
        if (!lightbox) return;
        lightbox.classList.remove('is-open');
        resetLightboxZoom();
    };

    /* ----------------------------------------------------------- 顶部状态与整页绘制 */

    const headMetaHtml = () => {
        const catalog = state.catalog;
        const allRows = rows();
        const installedRows = allRows.filter((row) => row.installed);
        const enabledCount = installedRows.filter((row) => row.enabled).length;
        const updateCount = installedRows.filter((row) => row.hasUpdate).length;
        const pieces = [];

        if (catalog) {
            const where = catalog.source === 'network'
                ? t('刚刚从官方站读取', 'fetched from the official site')
                : t(`缓存于 ${relativeTime(catalog.fetchedAt)}`, `cached ${relativeTime(catalog.fetchedAt)}`);
            pieces.push(`<span>${esc(t(`共 ${allRows.length} 个模组 · ${where}`, `${allRows.length} mods · ${where}`))}</span>`);
        }
        pieces.push(`<span>${esc(t(`已装 ${installedRows.length} 个（已启用 ${enabledCount}）`, `${installedRows.length} installed (${enabledCount} enabled)`))}</span>`);
        if (updateCount > 0) {
            pieces.push(`<span style="color:var(--mm-ink)">${esc(t(`${updateCount} 个可更新`, `${updateCount} updates`))}</span>`);
        }
        if (catalog && catalog.stale && catalog.error) {
            pieces.push(`<span>${esc(t('离线：', 'Offline: '))}${esc(humanError(catalog.error))}</span>`);
        }
        pieces.push(`<a data-act="external" data-url="${esc(CATALOG_ORIGIN)}">${esc(t('在浏览器打开官方站', 'Open the official site'))}</a>`);
        return pieces.join('');
    };

    const syncToolbarControls = () => {
        const allRows = rows();
        const installedCount = allRows.filter((row) => row.installed).length;
        const enabledCount = allRows.filter((row) => row.installed && row.enabled).length;
        const disabledCount = installedCount - enabledCount;
        const updateCount = allRows.filter((row) => row.hasUpdate).length;

        if (headActions) {
            const batchBtn = headActions.querySelector('[data-act="toggle-batch"]');
            if (batchBtn) {
                batchBtn.classList.toggle('is-active', state.batchMode);
                batchBtn.disabled = Boolean(state.batchRun);
            }
            const refreshBtn = headActions.querySelector('[data-act="refresh"]');
            if (refreshBtn) refreshBtn.disabled = state.loading || Boolean(state.batchRun);
            headActions.querySelectorAll('[data-view]').forEach((button) => {
                button.classList.toggle('is-on', button.dataset.view === state.view);
            });
        }

        if (toolbar) {
            const counts = {
                all: null,
                installed: installedCount,
                enabled: enabledCount,
                disabled: disabledCount,
                updates: updateCount,
            };
            toolbar.querySelectorAll('[data-status-filter]').forEach((element) => {
                const key = element.dataset.statusFilter;
                element.classList.toggle('is-on', key === state.statusFilter);
                const badge = element.querySelector('b');
                if (badge && counts[key] !== null) {
                    badge.textContent = counts[key] > 0 ? String(counts[key]) : '';
                }
            });
            const input = toolbar.querySelector('input[data-search]');
            if (input && input.value !== state.query) input.value = state.query;
            const clearBtn = toolbar.querySelector('[data-act="clear-search"]');
            if (clearBtn) clearBtn.hidden = !state.query;
            const originSelect = toolbar.querySelector('select[data-origin-select]');
            if (originSelect && originSelect.value !== state.originFilter) originSelect.value = state.originFilter;
            const sortSelect = toolbar.querySelector('select[data-sort-select]');
            if (sortSelect && sortSelect.value !== state.sort) sortSelect.value = state.sort;
        }
    };

    const paint = () => {
        if (!root || !body) return;
        const keepTop = body.scrollTop;
        root.classList.toggle('is-batch', state.batchMode);
        if (headMeta) headMeta.innerHTML = headMetaHtml();
        syncToolbarControls();
        body.innerHTML = listHtml();
        body.scrollTop = keepTop;
        bindThumbs(body);
        applyFilter({ updateCategories: true });
        paintBatchBar();
        paintSheet();
    };

    /* ----------------------------------------------------------- 封面按需加载 */

    let thumbObserver = null;
    const thumbPending = new Set();
    let thumbFrame = 0;
    const loadedThumbs = new Set();

    const thumbUrl = (image) => image.dataset.src || image.getAttribute('src') || '';

    const loadThumb = (image) => {
        thumbPending.delete(image);
        thumbObserver?.unobserve(image);
        if (!image.getAttribute('src') && image.dataset.src) {
            image.setAttribute('src', image.dataset.src);
        }
    };

    const loadThumbsInView = () => {
        if (!body || thumbPending.size === 0) return;
        const view = body.getBoundingClientRect();
        if (!view.height) return;
        const top = view.top - 160;
        const bottom = view.bottom + 580;
        Array.from(thumbPending).forEach((image) => {
            if (!image.isConnected) {
                thumbPending.delete(image);
                return;
            }
            const rect = image.getBoundingClientRect();
            if (rect.height === 0 && rect.width === 0) return;
            if (rect.bottom < top || rect.top > bottom) return;
            loadThumb(image);
        });
    };

    const syncScrollbar = () => {
        if (!body || !scrollbarEl) return false;
        const thumb = scrollbarEl.firstElementChild;
        const viewH = body.clientHeight;
        const contentH = body.scrollHeight;
        if (!thumb || viewH <= 0 || contentH <= viewH + 4) {
            scrollbarEl.classList.remove('is-on');
            return false;
        }
        const trackH = scrollbarEl.clientHeight;
        const height = Math.max(30, Math.round((trackH * viewH) / contentH));
        const max = contentH - viewH;
        const ratio = max > 0 ? Math.min(1, Math.max(0, body.scrollTop / max)) : 0;
        thumb.style.height = `${height}px`;
        thumb.style.transform = `translateY(${Math.round((trackH - height) * ratio)}px)`;
        return true;
    };

    const flashScrollbar = () => {
        if (!scrollbarEl) return;
        if (!syncScrollbar()) return;
        scrollbarEl.classList.add('is-on');
        window.clearTimeout(scrollHideTimer);
        scrollHideTimer = window.setTimeout(() => {
            if (scrollbarEl) scrollbarEl.classList.remove('is-on');
        }, 900);
    };

    const onBodyScroll = () => {
        flashScrollbar();
        queueThumbCheck();
    };

    const queueThumbCheck = () => {
        if (thumbFrame) return;
        thumbFrame = window.setTimeout(() => {
            thumbFrame = 0;
            loadThumbsInView();
        }, 80);
    };

    const ensureThumbObserver = () => {
        if (thumbObserver || typeof IntersectionObserver !== 'function' || !body) return thumbObserver;
        thumbObserver = new IntersectionObserver(
            (entries) => {
                entries.forEach((entry) => {
                    if (entry.isIntersecting) loadThumb(entry.target);
                });
            },
            { root: body, rootMargin: '140px 0px 580px 0px', threshold: 0 }
        );
        return thumbObserver;
    };

    const bindThumbs = (scope) => {
        const rootEl = scope ?? body;
        if (!rootEl) return;
        const isList = rootEl === body;
        if (isList) {
            ensureThumbObserver();
            thumbObserver?.disconnect();
            thumbPending.clear();
        }

        rootEl.querySelectorAll('img[data-thumb]').forEach((image) => {
            const holder = image.parentElement;
            const settle = () => holder?.classList.remove('is-pending');
            const markPending = () => holder?.classList.add('is-pending');

            const ready = () => {
                settle();
                const url = thumbUrl(image);
                if (url) loadedThumbs.add(url);
                delete image.dataset.retried;
                image.classList.add('is-ready');
            };
            const broken = () => {
                if (image.dataset.retried !== '1' && thumbUrl(image)) {
                    image.dataset.retried = '1';
                    image.classList.remove('is-ready');
                    image.removeAttribute('src');
                    markPending();
                    window.setTimeout(() => {
                        if (!image.isConnected) return;
                        const url = thumbUrl(image);
                        if (!url) return;
                        image.setAttribute('src', url.includes('?') ? `${url}&retry=1` : `${url}?retry=1`);
                    }, 2000);
                    return;
                }
                settle();
                if (!holder) return;
                const fallback = document.createElement('div');
                fallback.className = 'mm-ph';
                fallback.textContent = '♪';
                image.replaceWith(fallback);
            };

            if (image.getAttribute('src') && image.complete && image.naturalWidth > 0) {
                ready();
                return;
            }
            if (loadedThumbs.has(thumbUrl(image))) {
                settle();
                image.classList.add('is-ready');
                if (!image.getAttribute('src') && image.dataset.src) image.setAttribute('src', image.dataset.src);
                return;
            }
            if (image.dataset.bound === '1') return;
            image.dataset.bound = '1';
            image.addEventListener('load', ready);
            image.addEventListener('error', broken);

            if (!image.getAttribute('src') && image.dataset.src) {
                markPending();
                thumbPending.add(image);
                thumbObserver?.observe(image);
            }
        });

        loadThumbsInView();
    };

    /* ----------------------------------------------------------- 底部安全区 */

    let safeBottom = 0;

    const measureSafeBottom = () => {
        if (!root || !root.isConnected) return;
        const rect = root.getBoundingClientRect();
        if (rect.height < 40) return;

        let bar = null;
        try {
            bar = document.querySelector('[data-folium-part="progress.root"]');
        } catch (_) {
            bar = null;
        }
        if (!bar || !bar.getClientRects().length) return;
        const barRect = bar.getBoundingClientRect();
        if (barRect.height <= 0 || barRect.bottom <= 0) return;

        let top = barRect.top;
        let node = bar;
        for (let depth = 0; depth < 8; depth += 1) {
            const parent = node.parentElement;
            if (!parent || parent === document.body || parent === document.documentElement) break;
            if (parent.contains(root)) break;
            const box = parent.getBoundingClientRect();
            if (box.height <= 0 || box.height > 260) break;
            if (box.width < 120) break;
            if (box.bottom < rect.bottom - 48) break;
            top = Math.min(top, box.top);
            node = parent;
        }

        const collapsed = Math.max(0, rect.bottom - top);
        const next = Math.min(240, Math.round(collapsed * 1.5) + 10);
        if (next > safeBottom) safeBottom = next;
        const cssValue = `${safeBottom}px`;
        if (root.style.getPropertyValue('--mm-safe-bottom') !== cssValue) {
            root.style.setProperty('--mm-safe-bottom', cssValue);
        }
    };

    /* ----------------------------------------------------------- 交互分发 */

    const toggleCardSelected = (id) => {
        if (!id || id === SELF_MOD_ID) {
            if (id === SELF_MOD_ID) {
                toast(t('批量操作会自动跳过「模组市场」自身。', 'Mod Market itself is excluded from batch selection.'), 'info');
            }
            return;
        }
        if (state.selected.has(id)) state.selected.delete(id);
        else state.selected.add(id);

        const escapedId = typeof window.CSS?.escape === 'function' ? window.CSS.escape(id) : id;
        const card = body?.querySelector(`[data-card="${escapedId}"]`);
        if (card) card.classList.toggle('is-selected', state.selected.has(id));
        paintBatchBar();
    };

    const syncSelectedCardClasses = () => {
        if (!body) return;
        body.querySelectorAll('[data-card]').forEach((card) => {
            const id = card.dataset.card;
            card.classList.toggle('is-selected', Boolean(state.batchMode && id && state.selected.has(id)));
        });
    };

    const dispatch = (event) => {
        const node = event.target instanceof Element ? event.target : null;
        if (!node) return;

        // 点在分类面板外时顺手关掉「更多」悬浮面板
        if (state.catPopOpen && !node.closest('.mm-cat-pop') && !node.closest('[data-act="cat-more"]')) {
            closeCatPop();
        }

        // 顶部固定分类栏（含「更多」面板）切换
        const catBtn = node.closest('[data-cat]');
        if (catBtn && catbar?.contains(catBtn)) {
            const nextCat = catBtn.dataset.cat || 'all';
            state.category = nextCat;
            closeCatPop();
            if (body) body.scrollTop = 0;
            applyFilter({ updateCategories: true });
            return;
        }

        // 视图模式切换（网格 / 列表）
        const viewBtn = node.closest('[data-view]');
        if (viewBtn) {
            const nextView = viewBtn.dataset.view === 'list' ? 'list' : 'grid';
            if (nextView !== state.view) {
                state.view = nextView;
                saveUiPrefs({ view: state.view });
                paint();
            }
            return;
        }

        // 状态筛选胶囊（全部 / 已安装 / 已启用 / 已停用 / 可更新）
        const statusChip = node.closest('[data-status-filter]');
        if (statusChip) {
            state.statusFilter = statusChip.dataset.statusFilter || 'all';
            syncToolbarControls();
            if (body) body.scrollTop = 0;
            applyFilter({ updateCategories: true });
            return;
        }

        const actEl = node.closest('[data-act]');
        if (!actEl) {
            const card = node.closest('[data-card]');
            if (card?.dataset.card) {
                if (state.batchMode && !state.batchRun) {
                    toggleCardSelected(card.dataset.card);
                } else {
                    openSheet(card.dataset.card);
                }
            }
            return;
        }

        const action = actEl.dataset.act;
        const id = actEl.dataset.id;

        if (action === 'cat-more') {
            state.catPopOpen = !state.catPopOpen;
            if (catPop) {
                if (state.catPopOpen) {
                    renderCatPop(computeCategoryStats());
                    catPop.hidden = false;
                } else {
                    catPop.hidden = true;
                }
            }
            catMoreBtn?.classList.toggle('is-open', state.catPopOpen);
            catMoreBtn?.setAttribute('aria-expanded', state.catPopOpen ? 'true' : 'false');
            return;
        }
        if (action === 'cat-pop-mode') {
            state.catPopAll = !state.catPopAll;
            renderCatPop(computeCategoryStats());
            return;
        }
        if (action === 'clear-search') {
            state.query = '';
            const input = toolbar?.querySelector('input[data-search]');
            if (input) {
                input.value = '';
                input.focus();
            }
            syncToolbarControls();
            applyFilter({ updateCategories: true });
            return;
        }
        if (action === 'toggle-batch') {
            if (state.batchRun) return;
            state.batchMode = !state.batchMode;
            if (!state.batchMode) state.selected.clear();
            paint();
            return;
        }
        if (action === 'sel-all-visible') {
            const visible = visibleRows().filter((row) => !row.isSelf);
            const allChecked = visible.length > 0 && visible.every((row) => state.selected.has(row.id));
            if (allChecked) {
                visible.forEach((row) => state.selected.delete(row.id));
            } else {
                visible.forEach((row) => state.selected.add(row.id));
            }
            syncSelectedCardClasses();
            paintBatchBar();
            return;
        }
        if (action === 'sel-installed') {
            state.selected.clear();
            visibleRows().forEach((row) => {
                if (row.installed && !row.isSelf) state.selected.add(row.id);
            });
            syncSelectedCardClasses();
            paintBatchBar();
            return;
        }
        if (action === 'sel-enabled') {
            state.selected.clear();
            visibleRows().forEach((row) => {
                if (row.installed && row.enabled && !row.isSelf) state.selected.add(row.id);
            });
            syncSelectedCardClasses();
            paintBatchBar();
            return;
        }
        if (action === 'sel-clear') {
            state.selected.clear();
            syncSelectedCardClasses();
            paintBatchBar();
            return;
        }
        if (action === 'batch-disable') {
            const bt = batchTargets();
            if (bt.disableTargets.length > 0) void runBatch('disable', bt.disableTargets);
            return;
        }
        if (action === 'batch-enable') {
            const bt = batchTargets();
            if (bt.enableTargets.length > 0) void runBatch('enable', bt.enableTargets);
            return;
        }
        if (action === 'batch-update') {
            const bt = batchTargets();
            if (bt.updateTargets.length > 0) void runBatch('update', bt.updateTargets);
            return;
        }
        if (action === 'batch-install') {
            const bt = batchTargets();
            if (bt.installTargets.length > 0) void runBatch('install', bt.installTargets);
            return;
        }
        if (action === 'batch-uninstall') {
            const bt = batchTargets();
            if (bt.uninstallTargets.length > 0) openUninstallConfirm(bt);
            return;
        }
        if (action === 'confirm-cancel') {
            closeUninstallConfirm();
            return;
        }
        if (action === 'confirm-uninstall-go') {
            const targets = state.confirmUninstall?.targets ?? [];
            closeUninstallConfirm();
            if (targets.length > 0) void runBatch('uninstall', targets);
            return;
        }
        if (action === 'batch-stop') {
            if (state.batchRun) {
                state.batchRun.cancelled = true;
                paintBatchBar();
            }
            return;
        }

        if (action === 'sheet-close') {
            closeSheet();
            return;
        }
        if (action === 'lightbox-close') {
            if (lightbox?.dataset.suppressClick === '1') {
                delete lightbox.dataset.suppressClick;
                return;
            }
            if (node.tagName === 'IMG') return;
            closeLightbox();
            return;
        }
        if (action === 'zoom') {
            openLightbox(actEl.dataset.url);
            return;
        }
        if (action === 'expand' && id) {
            if (state.expanded.has(id)) state.expanded.delete(id);
            else state.expanded.add(id);
            paintSheet();
            return;
        }
        if (action === 'refresh' || action === 'retry') {
            void refresh({ force: true });
            return;
        }
        if (action === 'detail' && id) {
            openSheet(id);
            return;
        }
        if (action === 'external') {
            event.preventDefault();
            openInBrowser(actEl.dataset.url);
            return;
        }
        if (action === 'open-dir') {
            void bridge()?.openModsDirectory?.();
            return;
        }
        if (action === 'update-all') {
            void updateAll();
            return;
        }
        if ((action === 'install' || action === 'enable' || action === 'disable' || action === 'uninstall') && id) {
            const row = rows().find((entry) => entry.id === id);
            if (!row) return;
            if (action === 'install') void install(row);
            else if (action === 'enable') void toggleSingle(row, true);
            else if (action === 'disable') void toggleSingle(row, false);
            else if (action === 'uninstall') void uninstallSingle(row);
        }
    };

    /* ----------------------------------------------------------- 构建页面骨架 */

    const buildDom = (container, ctx) => {
        try {
            container.querySelectorAll('[data-mm-root]').forEach((node) => node.remove());
        } catch (_) {}

        root = document.createElement('div');
        root.className = 'mm-root';
        root.dataset.mmRoot = '1';

        const style = document.createElement('style');
        style.textContent = CSS;

        const head = document.createElement('div');
        head.className = 'mm-head';
        head.innerHTML =
            `<div class="mm-title">${esc(t('模组市场', 'Mod market'))}<small>${esc(
                t('全部分类顶部固定，已安装模组归入对应分类，支持批量启停与卸载', 'Pinned categories with installed mods & batch management')
            )}</small></div>` +
            `<div class="mm-head-actions">` +
            `<div class="mm-seg" role="group" aria-label="${esc(t('切换视图', 'Switch view'))}">` +
            `<button type="button" data-view="grid" class="${state.view === 'grid' ? 'is-on' : ''}" title="${esc(t('网格视图', 'Grid view'))}">${SVG_GRID}</button>` +
            `<button type="button" data-view="list" class="${state.view === 'list' ? 'is-on' : ''}" title="${esc(t('紧凑列表视图', 'List view'))}">${SVG_LIST}</button>` +
            `</div>` +
            `<button type="button" class="mm-btn is-small${state.batchMode ? ' is-active' : ''}" data-act="toggle-batch" title="${esc(t('批量卸载、停用、启用与更新', 'Batch uninstall, disable, enable & update'))}">${SVG_CHECK_BOX}${esc(t('批量管理', 'Batch'))}</button>` +
            `<button type="button" class="mm-btn is-small is-ghost" data-act="refresh" title="${esc(t('刷新市场', 'Refresh'))}">${SVG_REFRESH}${esc(t('刷新', 'Refresh'))}</button>` +
            `</div>` +
            `<div class="mm-meta"></div>`;
        headMeta = head.querySelector('.mm-meta');
        headActions = head.querySelector('.mm-head-actions');

        // 顶部固定分类栏（位于搜索与内容区最上方，不随内容滚动）
        catbar = document.createElement('nav');
        catbar.className = 'mm-catbar';
        catbar.setAttribute('aria-label', t('模组分类', 'Mod categories'));
        catTrack = document.createElement('div');
        catTrack.className = 'mm-catbar-track';
        catMoreBtn = document.createElement('button');
        catMoreBtn.type = 'button';
        catMoreBtn.className = 'mm-cat-more';
        catMoreBtn.dataset.act = 'cat-more';
        catMoreBtn.hidden = true;
        catMoreBtn.setAttribute('aria-expanded', 'false');
        catMoreBtn.setAttribute('aria-haspopup', 'true');
        catPop = document.createElement('div');
        catPop.className = 'mm-cat-pop';
        catPop.hidden = true;
        catbar.append(catTrack, catMoreBtn, catPop);

        toolbar = document.createElement('div');
        toolbar.className = 'mm-toolbar';
        toolbar.innerHTML =
            `<label class="mm-search"><span class="mm-search-ico">${SVG_SEARCH}</span><input type="search" data-search placeholder="${esc(
                t('搜索名称、作者、分类、标签、说明', 'Search name, author, category, tags, description')
            )}" spellcheck="false"><button type="button" class="mm-search-clear" data-act="clear-search" hidden aria-label="${esc(t('清空搜索', 'Clear search'))}">${SVG_CLOSE}</button></label>` +
            `<div class="mm-chips">` +
            [
                ['all', t('全部', 'All')],
                ['installed', t('已安装', 'Installed')],
                ['enabled', t('已启用', 'Enabled')],
                ['disabled', t('已停用', 'Disabled')],
                ['updates', t('可更新', 'Updates')],
            ]
                .map(([key, label]) =>
                    `<button type="button" class="mm-chip${state.statusFilter === key ? ' is-on' : ''}" data-status-filter="${key}">${esc(label)}<b></b></button>`
                )
                .join('') +
            `</div>` +
            `<div class="mm-selects">` +
            `<select class="mm-select" data-origin-select aria-label="${esc(t('来源筛选', 'Origin filter'))}">` +
            `<option value="all">${esc(t('全部来源', 'All sources'))}</option>` +
            `<option value="official">${esc(t('官方', 'Official'))}</option>` +
            `<option value="community">${esc(t('社区', 'Community'))}</option>` +
            `<option value="beta">Beta</option>` +
            `<option value="local">${esc(t('本地', 'Local'))}</option>` +
            `</select>` +
            `<select class="mm-select" data-sort-select aria-label="${esc(t('排序方式', 'Sort by'))}">` +
            `<option value="installed">${esc(t('已装优先', 'Installed first'))}</option>` +
            `<option value="name">${esc(t('按名称', 'By name'))}</option>` +
            `<option value="updated">${esc(t('最近更新', 'Recently updated'))}</option>` +
            `</select>` +
            `</div>`;

        batchBar = document.createElement('div');
        batchBar.className = 'mm-batchbar';
        batchBar.hidden = true;

        bodyWrap = document.createElement('div');
        bodyWrap.className = 'mm-body-wrap';
        body = document.createElement('div');
        body.className = 'mm-body';
        body.addEventListener('scroll', onBodyScroll, { passive: true });
        scrollbarEl = document.createElement('div');
        scrollbarEl.className = 'mm-sb';
        scrollbarEl.innerHTML = '<i></i>';
        bodyWrap.append(body, scrollbarEl);

        sheetWrap = document.createElement('div');
        sheetWrap.className = 'mm-sheet-wrap';
        sheetWrap.hidden = true;
        sheetWrap.innerHTML =
            `<div class="mm-sheet-backdrop" data-act="sheet-close"></div>` +
            `<section class="mm-sheet" role="dialog" aria-modal="true">` +
            `<div class="mm-sheet-grab"></div>` +
            `<button type="button" class="mm-sheet-close" data-act="sheet-close" aria-label="${esc(t('关闭', 'Close'))}">${SVG_CLOSE}</button>` +
            `<div class="mm-sheet-scroll"></div>` +
            `<div class="mm-sheet-footer"></div>` +
            `</section>`;
        sheetScroll = sheetWrap.querySelector('.mm-sheet-scroll');
        sheetFooter = sheetWrap.querySelector('.mm-sheet-footer');

        confirmWrap = document.createElement('div');
        confirmWrap.className = 'mm-confirm-wrap';
        confirmWrap.hidden = true;

        lightbox = document.createElement('div');
        lightbox.className = 'mm-lightbox';
        lightbox.dataset.act = 'lightbox-close';
        lightbox.innerHTML =
            '<img alt="" referrerpolicy="no-referrer" draggable="false">' +
            `<div class="mm-lb-hint">${esc(t('滚轮缩放 · 点图片外关闭', 'Scroll to zoom · click outside to close'))}</div>` +
            `<button type="button" class="mm-lb-close" data-act="lightbox-close" aria-label="${esc(t('关闭', 'Close'))}">${SVG_CLOSE}</button>`;
        lightbox.addEventListener('wheel', onLightboxWheel, { passive: false });
        lightbox.addEventListener('pointerdown', onLightboxPointerDown);
        lightbox.addEventListener('pointermove', onLightboxPointerMove);
        lightbox.addEventListener('pointerup', onLightboxPointerUp);
        lightbox.addEventListener('pointercancel', onLightboxPointerUp);
        lightbox.addEventListener('dblclick', onLightboxDoubleClick);

        root.append(style, head, catbar, toolbar, batchBar, bodyWrap, sheetWrap, confirmWrap, lightbox);
        container.appendChild(root);

        const onKeyDown = (event) => {
            if (event.key !== 'Escape' && event.key !== 'Esc') return;
            if (lightbox.classList.contains('is-open')) {
                closeLightbox();
                return;
            }
            if (confirmWrap && !confirmWrap.hidden) {
                closeUninstallConfirm();
                return;
            }
            if (state.catPopOpen) {
                closeCatPop();
                return;
            }
            if (sheetWrap && !sheetWrap.hidden) {
                closeSheet();
                return;
            }
            if (state.batchMode && !state.batchRun) {
                state.batchMode = false;
                state.selected.clear();
                paint();
            }
        };

        const onDocClick = (event) => {
            if (!state.catPopOpen) return;
            const target = event.target instanceof Node ? event.target : null;
            if (!target || !root?.contains(target)) closeCatPop();
        };

        root.addEventListener('click', dispatch);
        document.addEventListener('click', onDocClick);
        document.addEventListener('keydown', onKeyDown);

        let searchTimer = 0;
        toolbar.addEventListener('input', (event) => {
            const input = event.target;
            if (!(input instanceof HTMLInputElement) || input.dataset.search === undefined) return;
            state.query = input.value;
            const clearBtn = toolbar?.querySelector('[data-act="clear-search"]');
            if (clearBtn) clearBtn.hidden = !state.query;
            window.clearTimeout(searchTimer);
            searchTimer = window.setTimeout(() => applyFilter({ updateCategories: true }), 140);
        });

        toolbar.addEventListener('change', (event) => {
            const target = event.target;
            if (!(target instanceof HTMLSelectElement)) return;
            if (target.dataset.originSelect !== undefined) {
                state.originFilter = target.value || 'all';
                if (body) body.scrollTop = 0;
                applyFilter({ updateCategories: true });
            } else if (target.dataset.sortSelect !== undefined) {
                state.sort = target.value || 'installed';
                saveUiPrefs({ sort: state.sort });
                paint();
            }
        });

        // 主题同步（使用 Folium 2 规范的 ctx.onChange）
        const applyTheme = () => {
            if (!root) return;
            let theme = null;
            try {
                theme = ctx?.getTheme?.() ?? null;
            } catch (_) {
                theme = null;
            }
            if (!theme) return;
            const background = theme.backgroundColor || '#15151b';
            const ink = theme.primaryColor || '#e9e9ef';
            const muted = theme.secondaryColor || '#8b8b97';
            const accent = theme.accentColor || theme.primaryColor || '#b6a1f0';
            root.style.setProperty('--mm-ink', ink);
            root.style.setProperty('--mm-muted', muted);
            root.style.setProperty('--mm-accent', accent);
            root.style.setProperty('--mm-bg', background);
        };
        applyTheme();

        let offTheme = () => {};
        try {
            if (typeof ctx?.onChange === 'function') {
                const handle = ctx.onChange(applyTheme);
                offTheme = typeof handle === 'function' ? handle : () => {};
            }
        } catch (error) {
            warn(`主题订阅失败：${String(error?.message || error)}`);
        }

        // 宿主模组状态变化时自动同步（例如在设置页启停/卸载了其他模组）
        let offHostMods = () => {};
        let hostSyncTimer = 0;
        try {
            const api = bridge();
            if (typeof api?.onModsStateChanged === 'function') {
                const unsub = api.onModsStateChanged(() => {
                    if (state.batchRun || !state.mounted) return;
                    window.clearTimeout(hostSyncTimer);
                    hostSyncTimer = window.setTimeout(() => {
                        if (!state.batchRun && state.mounted) void refresh({ force: false, quiet: true });
                    }, 260);
                });
                if (typeof unsub === 'function') offHostMods = unsub;
            }
        } catch (_) {}

        let catResizeTimer = 0;
        const scheduleCatLayout = () => {
            window.clearTimeout(catResizeTimer);
            catResizeTimer = window.setTimeout(() => layoutCatbar(), 40);
        };

        const onResize = () => {
            measureSafeBottom();
            scheduleCatLayout();
            queueThumbCheck();
        };
        window.addEventListener('resize', onResize);

        const safeTimer = window.setInterval(measureSafeBottom, 1200);
        let safeObserver = null;
        if (typeof ResizeObserver === 'function') {
            try {
                safeObserver = new ResizeObserver(() => {
                    measureSafeBottom();
                    scheduleCatLayout();
                });
                safeObserver.observe(root);
                if (catbar) safeObserver.observe(catbar);
            } catch (_) {
                safeObserver = null;
            }
        }
        const onVisible = () => {
            if (document.visibilityState !== 'visible') return;
            window.setTimeout(() => {
                measureSafeBottom();
                layoutCatbar();
                queueThumbCheck();
            }, 60);
        };
        document.addEventListener('visibilitychange', onVisible);

        const settings = readSettings();
        paint();
        void refresh({ force: settings.autoCheck });

        const raf = typeof requestAnimationFrame === 'function'
            ? requestAnimationFrame
            : (callback) => window.setTimeout(callback, 16);
        raf(() => {
            measureSafeBottom();
            layoutCatbar();
        });
        window.setTimeout(() => {
            measureSafeBottom();
            layoutCatbar();
        }, 350);
        window.setTimeout(measureSafeBottom, 1200);

        return () => {
            try {
                offTheme();
            } catch (_) {}
            try {
                offHostMods();
            } catch (_) {}
            window.clearTimeout(hostSyncTimer);
            window.clearTimeout(catResizeTimer);
            window.clearTimeout(searchTimer);
            document.removeEventListener('click', onDocClick);
            document.removeEventListener('keydown', onKeyDown);
            document.removeEventListener('visibilitychange', onVisible);
            window.removeEventListener('resize', onResize);
            window.clearInterval(safeTimer);
            safeObserver?.disconnect();
            root?.removeEventListener('click', dispatch);
            body?.removeEventListener('scroll', onBodyScroll);
            if (scrollHideTimer) window.clearTimeout(scrollHideTimer);
            if (thumbFrame) window.clearTimeout(thumbFrame);
            thumbFrame = 0;
            thumbPending.clear();
            thumbObserver?.disconnect();
            thumbObserver = null;
            root?.remove();
            root = null;
            body = null;
            bodyWrap = null;
            scrollbarEl = null;
            headMeta = null;
            headActions = null;
            catbar = null;
            catTrack = null;
            catMoreBtn = null;
            catPop = null;
            toolbar = null;
            batchBar = null;
            sheetWrap = null;
            sheetScroll = null;
            sheetFooter = null;
            confirmWrap = null;
            lightbox = null;
            state.mounted = false;
            state.detailId = null;
            state.catPopOpen = false;
            state.confirmUninstall = null;
            state.expanded.clear();
        };
    };

    /* ----------------------------------------------------------- 注册入口 */

    const mount = (container, ctx) => {
        if (ctx?.locale) locale = ctx.locale;
        state.mounted = true;
        return buildDom(container, ctx);
    };

    const handles = [];

    try {
        const homeTabs = folium.registries?.homeTabs;
        if (homeTabs?.register) {
            handles.push(
                homeTabs.register({
                    id: 'market',
                    label: L('模组市场', 'Mod market'),
                    order: 900,
                    mount,
                })
            );
        } else if (folium.registries?.playerPanelTabs?.register) {
            handles.push(
                folium.registries.playerPanelTabs.register({
                    id: 'market',
                    label: L('模组市场', 'Mod market'),
                    order: 260,
                    mount,
                })
            );
        }
    } catch (error) {
        warn(`市场页面注册失败：${String(error?.message || error)}`);
    }

    try {
        handles.push(
            folium.registries?.commands?.register?.({
                id: 'open-market',
                label: L('打开模组市场', 'Open the mod market'),
                description: L('浏览官方模组市场，按分类查找并一键安装、启停、批量卸载模组', 'Browse the mod market by category with batch manage actions'),
                run: () => {
                    try {
                        folium.ui.openHomeTab('market');
                    } catch (error) {
                        const message = String(error?.message || error);
                        warn(`openHomeTab 失败：${message}`);
                        toast(t('这个宿主版本没有首页标签页，请从首页导航进入模组市场。', 'This host has no home tabs; open the market from the home navigation.'), 'error');
                    }
                },
            })
        );
    } catch (error) {
        warn(`命令注册失败：${String(error?.message || error)}`);
    }

    return () => {
        handles.forEach((handle) => {
            try {
                handle?.unregister?.();
            } catch (_) {}
        });
        state.jobs.clear();
    };
}
