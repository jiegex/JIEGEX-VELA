package com.jiegex.vela.tv

import android.app.Activity
import android.app.AlertDialog
import android.app.Dialog
import android.graphics.Color
import android.graphics.BitmapFactory
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.TextureView
import android.widget.FrameLayout
import android.view.KeyEvent
import android.view.SurfaceView
import android.view.View
import android.view.ViewGroup
import android.webkit.WebView
import android.webkit.WebViewClient
import android.webkit.WebChromeClient
import android.widget.ArrayAdapter
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ListView
import android.widget.ImageView
import android.widget.GridLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.analytics.AnalyticsListener
import androidx.media3.exoplayer.upstream.DefaultBandwidthMeter
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.ui.SubtitleView
import org.json.JSONObject
import okhttp3.Request
import java.util.UUID
import java.util.concurrent.Executors
import java.util.concurrent.Future

/**
 * Minimal TV-first playback harness. It deliberately avoids decorative home UI until
 * native playback, first-frame recovery, session isolation and remote Back are proven.
 */
class MainActivity : Activity() {
    private lateinit var deviceProfile: DeviceProfile
    private data class LiveChannelEntry(val sourceId: String, val channel: ParsedChannel)

    private val handler = Handler(Looper.getMainLooper())
    private val sourceManager by lazy { SourceManager(this) }
    private val routePreferenceStore by lazy { RoutePreferenceStore(this) }
    private val watchHistory by lazy { WatchHistory(this) }
    private val episodeSkipStore by lazy { EpisodeSkipStore(this) }
    private val danmakuStore by lazy { DanmakuStore(this) }
    private val diagnostics by lazy { Diagnostics(this) }
    private val playbackStateTransitions = PlaybackStateTransitionTracker()
    private val io = Executors.newSingleThreadExecutor()
    private val oauthExecutor = Executors.newSingleThreadExecutor()
    private var oauthFuture: Future<*>? = null
    private var oauthDialog: AlertDialog? = null
    private var sessionStartedAtMs = 0L
    private var progressTask: Runnable? = null
    private var currentPlaybackTitle = ""
    private var currentPlaybackYear = 0
    private var currentEpisodeIndex = 0
    private var currentEpisodeUrls: List<String> = emptyList()
    private var outroAdvanceTriggered = false
    private var lastHistorySavedAtMs = 0L
    private var cmsDetailDialog: Dialog? = null
    private var cmsEpisodeListView: ListView? = null
    private var geekPanel: View? = null
    private var geekPanelVisible = false
    // Engineering-only remote unlock: UP UP DOWN DOWN LEFT RIGHT LEFT RIGHT CENTER.
    private val engineeringUnlockSequence = intArrayOf(
        KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_DPAD_UP,
        KeyEvent.KEYCODE_DPAD_DOWN, KeyEvent.KEYCODE_DPAD_DOWN,
        KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_DPAD_RIGHT,
        KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_DPAD_RIGHT,
        KeyEvent.KEYCODE_DPAD_CENTER
    )
    private var engineeringUnlockIndex = 0
    private var engineeringUnlockLastAtMs = 0L
    private var liveBrowserPanel: View? = null
    private var activeVideoDecoderName = "未知"
    private var bandwidthMeter: DefaultBandwidthMeter? = null
    private var mpvFallbackView: MpvFallbackView? = null
    private var usingMpvFallback = false
    private var mpvFallbackTimeout: Runnable? = null
    private var danmakuEnabled = true
    private var danmakuAlpha = 0.9f
    private var danmakuRegion = 0
    private val danmakuViews = linkedSetOf<TextView>()
    private var currentSourceId: String? = null
    private var player: ExoPlayer? = null
    private var activeSessionId: String? = null
    private var sessionGeneration = 0L
    private var routeIndex = 0
    private var activeRouteIdentity: ActiveRouteIdentity? = null
    // Stable identity of the source that was first in the un-reordered input list.
    // Route order may prefer a recently successful backup without redefining the primary.
    private var primaryRouteIdentityKey: String? = null
    private val primaryRecoveryGate = PrimaryRouteRecoveryGate()
    private var primaryRecoveryTask: Runnable? = null
    private var primaryProbeToken = 0L
    private var primaryProbeInFlightToken: Long? = null
    private var activeRouteChannelId = ""
    private var activeSessionTitle = ""
    private var manualRouteSelectedForSession = false
    private var pendingZapTask: Runnable? = null
    private var pendingZapIndex = -1
    private var pendingChannelZapTask: Runnable? = null
    private var pendingChannelZapEntry: LiveChannelEntry? = null
    private var initialLiveAutostartDone = false
    private var autoStartInProgress = false
    private val autoStartFallbackQueue = mutableListOf<LiveChannelEntry>()
    private var routes: List<String> = emptyList()
    private var routeMetadata: List<ParsedRoute> = emptyList()
    private var firstFrameRendered = false
    private var firstFrameTimeout: Runnable? = null
    private var qrTransferServer: QrSourceTransferServer? = null
    private var youtubePlayerWebView: WebView? = null
    private var qrTransferDialog: AlertDialog? = null
    private var sourceManagerDialog: AlertDialog? = null
    private var liveDrawerDialog: AlertDialog? = null
    private var drawerHideTask: Runnable? = null
    private var playbackControls: LinearLayout? = null
    private var routeStatusControl: Button? = null
    private var controlsHideTask: Runnable? = null
    private var shellHeader: View? = null
    private var shellDock: View? = null
    private var homeScreen: LinearLayout? = null
    private var rootContent: LinearLayout? = null
    private var playbackStateLabel: TextView? = null
    private val focusCoordinator = FocusCoordinator()
    private var homeContinueRow: LinearLayout? = null
    private var homeRecentChannelsRow: LinearLayout? = null
    private var currentVodId: String? = null
    private var pendingResumePositionMs = 0L
    private var activeVodEpisodeIdentityKey: String? = null
    private var sessionVodEpisodeIdentityKey: String? = null
    private var pendingVodRouteAssessments: Map<String, VodRouteAssessment> = emptyMap()
    private var automaticFailoverCount = 0
    private val attemptedAutomaticRouteKeys = mutableSetOf<String>()
    private var pendingFailoverPositionMs = 0L
    private var pendingFailoverDurationMs = 0L
    private var pendingAutomaticFailoverHint = false
    private var playbackHintView: TextView? = null
    private var playbackHintHideTask: Runnable? = null
    private data class KtvQueueItem(val title: String, val url: String)
    private val ktvQueue = mutableListOf<KtvQueueItem>()


    private lateinit var surface: SurfaceView
    private lateinit var videoContainer: FrameLayout
    private var textureView: TextureView? = null
    private var useTextureView = false
    private var livePlaybackSession = false
    private var subtitleView: SubtitleView? = null
    private var externalSubtitleUri: android.net.Uri? = null
    private var subtitleSourceUri: android.net.Uri? = null
    private var subtitleTempFile: java.io.File? = null
    private var subtitleTextSize = 0.05f
    private var subtitleDelayMs = 0L
    private var pendingSubtitleUpdate: Runnable? = null
    private lateinit var routeInput: EditText
    private lateinit var liveGuard: CheckBox
    private lateinit var userAgentInput: EditText
    private lateinit var refererInput: EditText
    private lateinit var status: TextView
    private lateinit var routeList: ListView
    private lateinit var groupList: ListView
    private lateinit var channelList: ListView
    private var loadedLiveChannels: List<LiveChannelEntry> = emptyList()
    private var playbackRequestLabel: String? = null
    private lateinit var sourceUpdatedLabel: TextView

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        deviceProfile = DeviceProfiler.profile(this)
        val settings = getSharedPreferences("vela_settings", MODE_PRIVATE)
        NetworkCompat.install(this, settings.getBoolean("legacy_tls", true))
        useTextureView = settings.getBoolean("texture_view", false)
        window.statusBarColor = Color.rgb(238, 245, 246)
        window.navigationBarColor = Color.rgb(238, 245, 246)
        buildConsumerScreen()
        // First launch installs the built-in subscription and starts loading without user setup.
        sourceManager.ensureDefaultSources()
        val enabledLiveSources = sourceManager.all().filter { it.enabled && it.kind == "M3U" }
        enabledLiveSources.firstOrNull()?.let { source -> handler.post { loadLiveSource(source) } }
    }

    private fun buildConsumerScreen() {
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            setPadding(dp(24), dp(20), dp(24), dp(20))
            setBackgroundColor(Color.TRANSPARENT)
            isFocusableInTouchMode = true
        }
        val panel = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(16), dp(12), dp(16), dp(12))
            background = GradientDrawable(GradientDrawable.Orientation.TL_BR,
                intArrayOf(Color.argb(228, 20, 43, 70), Color.argb(218, 12, 25, 47))).apply {
                cornerRadius = dp(18).toFloat()
                setStroke(dp(1), Color.argb(130, 90, 158, 205))
            }
        }
        panel.layoutParams = LinearLayout.LayoutParams(dp(380), ViewGroup.LayoutParams.MATCH_PARENT)

        panel.addView(label("VELA · ANDROID TV CORE", 20, Color.WHITE))
        panel.addView(label("极客参数面板 · 高级设置", 14, Color.LTGRAY).apply {
            setPadding(0, dp(8), 0, dp(12))
        })

        routeInput = EditText(this).apply {
            hint = "粘贴 HLS / MP4 地址，每行一条备用线路"
            setHintTextColor(Color.GRAY)
            setTextColor(Color.WHITE)
            textSize = 14f
            minLines = 4
            maxLines = 6
            gravity = Gravity.TOP
            inputType = android.text.InputType.TYPE_CLASS_TEXT or
                android.text.InputType.TYPE_TEXT_FLAG_MULTI_LINE or
                android.text.InputType.TYPE_TEXT_VARIATION_URI
            setPadding(dp(10), dp(10), dp(10), dp(10))
            setBackgroundColor(Color.rgb(39, 49, 64))
        }
        panel.addView(routeInput, LinearLayout.LayoutParams.MATCH_PARENT, dp(126))

        userAgentInput = EditText(this).apply {
            hint = "自定义 User-Agent（可留空）"
            setHintTextColor(Color.GRAY)
            setTextColor(Color.WHITE)
            textSize = 13f
            setSingleLine(true)
            setPadding(dp(10), dp(6), dp(10), dp(6))
            setBackgroundColor(Color.rgb(39, 49, 64))
        }
        panel.addView(userAgentInput, LinearLayout.LayoutParams.MATCH_PARENT, dp(46))

        refererInput = EditText(this).apply {
            hint = "自定义 Referer（可留空）"
            setHintTextColor(Color.GRAY)
            setTextColor(Color.WHITE)
            textSize = 13f
            setSingleLine(true)
            setPadding(dp(10), dp(6), dp(10), dp(6))
            setBackgroundColor(Color.rgb(39, 49, 64))
        }
        panel.addView(refererInput, LinearLayout.LayoutParams.MATCH_PARENT, dp(46))

        liveGuard = CheckBox(this).apply {
            text = "手动测试：低延迟直播模式"
            setTextColor(Color.WHITE)
            isChecked = false
            textSize = 13f
        }
        panel.addView(liveGuard)

        val playButton = Button(this).apply {
            text = "播放 / 开始测试"
            isFocusable = true
            isFocusableInTouchMode = true
            setOnClickListener { livePlaybackSession = liveGuard.isChecked; beginPlayback() }
        }
        panel.addView(playButton, LinearLayout.LayoutParams.MATCH_PARENT, dp(54))

        val stopButton = Button(this).apply {
            text = "停止播放"
            isFocusable = true
            setOnClickListener { stopPlayback("已停止") }
        }
        panel.addView(stopButton, LinearLayout.LayoutParams.MATCH_PARENT, dp(48))

        val rendererButton = Button(this).apply {
            text = if (useTextureView) "渲染模式：TextureView（点击切换）" else "渲染模式：SurfaceView（点击切换）"
            setOnClickListener {
                useTextureView = !useTextureView
                getSharedPreferences("vela_settings", MODE_PRIVATE).edit().putBoolean("texture_view", useTextureView).apply()
                text = if (useTextureView) "渲染模式：TextureView（点击切换）" else "渲染模式：SurfaceView（点击切换）"
                attachVideoOutput(player)
            }
        }
        panel.addView(rendererButton, LinearLayout.LayoutParams.MATCH_PARENT, dp(46))

        val tlsCompatibility = CheckBox(this).apply {
            text = "老设备 HTTPS / TLS 1.2 兼容模式"
            setTextColor(Color.WHITE)
            textSize = 13f
            isChecked = getSharedPreferences("vela_settings", MODE_PRIVATE).getBoolean("legacy_tls", true)
            setOnCheckedChangeListener { _, enabled ->
                getSharedPreferences("vela_settings", MODE_PRIVATE).edit().putBoolean("legacy_tls", enabled).apply()
                runCatching { NetworkCompat.configure(this@MainActivity, enabled) }
                    .onSuccess { Toast.makeText(this@MainActivity, if (enabled) "已启用 TLS 1.2 兼容" else "已恢复系统默认 TLS", Toast.LENGTH_SHORT).show() }
                    .onFailure { Toast.makeText(this@MainActivity, "网络设置失败：${it.message}", Toast.LENGTH_LONG).show() }
            }
        }
        panel.addView(tlsCompatibility)

        val sourceButton = Button(this).apply {
            text = "订阅源管理"
            setOnClickListener { showSourceManager() }
        }
        panel.addView(sourceButton, LinearLayout.LayoutParams.MATCH_PARENT, dp(46))
        val cloudResourcesButton = Button(this).apply {
            text = "我的资源 → 云盘"
            isAllCaps = false
            setOnClickListener { Toast.makeText(this@MainActivity, "云盘连接入口暂未在 Android TV 端开放；不会自动扫描设备或写入公共源配置。", Toast.LENGTH_LONG).show() }
        }
        panel.addView(cloudResourcesButton, LinearLayout.LayoutParams.MATCH_PARENT, dp(46))
        val diagnosticsButton = Button(this).apply {
            text = "播放诊断日志"
            setOnClickListener { showDiagnostics() }
        }
        panel.addView(diagnosticsButton, LinearLayout.LayoutParams.MATCH_PARENT, dp(46))
        val youtubeButton = Button(this).apply {
            text = "YouTube · 搜索 / 播放"
            setOnClickListener { showYouTubeSearch() }
        }
        panel.addView(youtubeButton, LinearLayout.LayoutParams.MATCH_PARENT, dp(46))
        val ktvButton = Button(this).apply {
            text = "KTV · 曲库 / 点歌队列"
            isAllCaps = false
            setOnClickListener { showKtvCatalog() }
        }
        panel.addView(ktvButton, LinearLayout.LayoutParams.MATCH_PARENT, dp(46))

        panel.addView(label("备用线路顺序", 14, Color.LTGRAY).apply {
            setPadding(0, dp(10), 0, dp(4))
        })
        routeList = ListView(this).apply {
            divider = null
            setBackgroundColor(Color.TRANSPARENT)
            isFocusable = true
        }
        panel.addView(routeList, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f))

        status = label("等待输入播放地址", 13, Color.rgb(98, 213, 199)).apply {
            setPadding(0, dp(10), 0, 0)
        }
        panel.addView(status)

        videoContainer = FrameLayout(this).apply { setBackgroundColor(Color.BLACK); isFocusable = true; isFocusableInTouchMode = true }
        attachVideoOutput(null)
        val screen = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(0, 0, 0, 0)
            setBackgroundColor(Color.rgb(241, 247, 247))
        }
        val homeHero = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(64), dp(58), dp(48), dp(42))
            background = GradientDrawable(GradientDrawable.Orientation.TL_BR,
                intArrayOf(Color.rgb(250, 253, 253), Color.rgb(232, 242, 242), Color.rgb(246, 250, 249)))
            addView(label("VELA  ·  为大屏而生", 20, Color.rgb(30, 52, 62)).apply {
                typeface = android.graphics.Typeface.create("sans-serif-medium", android.graphics.Typeface.BOLD)
            })
            addView(label("电视直播 · 影视点播 · 戏曲 · YouTube · KTV", 15, Color.rgb(89, 112, 119)).apply {
                setPadding(0, dp(7), 0, 0)
            })
        }
        homeHero.addView(Button(this).apply {
            text = "▶ 立即观看"
            isAllCaps = false
            textSize = 16f
            setTextColor(Color.rgb(36, 62, 68))
            typeface = android.graphics.Typeface.create("sans-serif-medium", android.graphics.Typeface.BOLD)
            background = GradientDrawable().apply {
                cornerRadius = dp(10).toFloat()
                setColor(Color.rgb(250, 253, 252))
            }
            setPadding(dp(26), dp(8), dp(26), dp(8))
            setOnClickListener { showLiveDrawer() }
        }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(52)).apply { topMargin = dp(24) })
        homeContinueRow = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
        homeRecentChannelsRow = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
        homeHero.addView(label("继续观看", 15, Color.rgb(58, 83, 91)).apply { setPadding(0, dp(14), 0, dp(4)) })
        homeHero.addView(homeContinueRow)
        homeHero.addView(label("最近常看频道", 15, Color.rgb(58, 83, 91)).apply { setPadding(0, dp(12), 0, dp(4)) })
        homeHero.addView(homeRecentChannelsRow)
        screen.addView(homeHero, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f))
        refreshHomeShelves()
        val liveBrowser = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        groupList = ListView(this).apply {
            id = View.generateViewId()
            divider = null
            isFocusable = true
            isFocusableInTouchMode = true
            itemsCanFocus = false
            choiceMode = ListView.CHOICE_MODE_SINGLE
            setBackgroundColor(Color.rgb(245, 249, 248))
        }
        channelList = ListView(this).apply {
            id = View.generateViewId()
            divider = null
            isFocusable = true
            isFocusableInTouchMode = true
            itemsCanFocus = false
            choiceMode = ListView.CHOICE_MODE_SINGLE
            setBackgroundColor(Color.rgb(245, 249, 248))
            nextFocusLeftId = groupList.id
        }
        groupList.nextFocusRightId = channelList.id
        liveBrowser.clipChildren = false
        liveBrowser.clipToPadding = false
        val groupColumn = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = GradientDrawable(GradientDrawable.Orientation.TL_BR,
                intArrayOf(Color.rgb(239, 246, 245), Color.rgb(229, 240, 239)))
        }
        val jieBrand = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(12), dp(10), dp(8), dp(2))
        }
        jieBrand.addView(ImageView(this).apply {
            setImageResource(R.drawable.jiegex_logo)
            scaleType = ImageView.ScaleType.FIT_CENTER
            adjustViewBounds = true
            contentDescription = "JIE 金色笑脸品牌标志"
        }, LinearLayout.LayoutParams(dp(104), dp(58)))
        groupColumn.addView(jieBrand)
        sourceUpdatedLabel = label("最新更新：等待首次拉取", 10, Color.rgb(112, 139, 143)).apply {
            setPadding(dp(12), 0, dp(8), dp(12))
            maxLines = 1
            ellipsize = android.text.TextUtils.TruncateAt.END
        }
        getSharedPreferences("vela_settings", MODE_PRIVATE).getString("live_last_refresh", null)?.let {
            sourceUpdatedLabel.text = "最新更新：$it"
        }
        groupColumn.addView(sourceUpdatedLabel)
        groupColumn.addView(groupList, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f))
        liveBrowser.addView(groupColumn, LinearLayout.LayoutParams(dp(190), ViewGroup.LayoutParams.MATCH_PARENT))
        liveBrowser.addView(channelList, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1f))
        liveBrowserPanel = liveBrowser
        liveBrowser.visibility = View.GONE
        screen.addView(liveBrowser, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f))
        videoContainer.visibility = View.GONE
        screen.addView(videoContainer, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f))
        homeScreen = screen
        

        // Diagnostics and raw URL inputs stay available, but never occupy the launch screen.
        geekPanel = panel
        panel.visibility = View.GONE
        root.addView(panel)
        root.addView(screen, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.MATCH_PARENT, 1f))
        rootContent = root

        // TV-first deep-space shell with capsule navigation; core panels remain mounted to preserve focus state.
        val shell = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            background = GradientDrawable(GradientDrawable.Orientation.TL_BR,
                intArrayOf(Color.rgb(246, 250, 250), Color.rgb(231, 240, 240)))
        }
        val header = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(22), dp(8), dp(22), dp(8))
            setBackgroundColor(Color.argb(220, 248, 251, 250))
        }
        header.addView(ImageView(this).apply {
            setImageResource(R.drawable.jiegex_logo)
            scaleType = ImageView.ScaleType.FIT_CENTER
            contentDescription = "JIEGEX 品牌标志"
        }, LinearLayout.LayoutParams(dp(92), dp(52)).apply { marginEnd = dp(18) })
        header.addView(label("VELA", 19, Color.rgb(36, 62, 68)).apply {
            typeface = android.graphics.Typeface.create("sans-serif-medium", android.graphics.Typeface.BOLD)
            letterSpacing = 0.18f
            setPadding(0, 0, dp(18), 0)
        })
        header.addView(Button(this).apply {
            text = "⋯"
             contentDescription = "更多 / 扩展"
            isAllCaps = false
            textSize = 24f
            setTextColor(Color.WHITE)
            background = GradientDrawable().apply {
                shape = GradientDrawable.OVAL
                setColor(Color.argb(90, 255, 255, 255))
                setStroke(dp(1), Color.argb(90, 255, 255, 255))
            }
            setOnClickListener { showMoreHub() }
        }, LinearLayout.LayoutParams(dp(48), dp(44)).apply { gravity = Gravity.END })
        shellHeader = header
        shell.addView(header, LinearLayout.LayoutParams.MATCH_PARENT, dp(62))
        shell.addView(root, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f))
        val dock = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER
            setPadding(dp(10), dp(8), dp(10), dp(8))
            background = GradientDrawable().apply {
                cornerRadius = dp(20).toFloat()
                setColor(Color.argb(238, 247, 251, 250))
                setStroke(dp(1), Color.argb(170, 211, 184, 132))
            }
        }
        fun dockItem(title: String, action: () -> Unit) {
            dock.addView(Button(this).apply {
                text = title
                isAllCaps = false
                textSize = 13f
                setTextColor(Color.rgb(48, 72, 78))
                background = GradientDrawable().apply {
                    cornerRadius = dp(14).toFloat()
                    setColor(Color.argb(230, 233, 242, 241))
                    setStroke(dp(1), Color.argb(70, 180, 157, 122))
                }
                setOnClickListener { action() }
            }, LinearLayout.LayoutParams(0, dp(48), 1f).apply {
                marginStart = dp(4); marginEnd = dp(4)
            })
        }
         dockItem("电视直播") { showLiveDrawer() }
         dockItem("影视点播") { showCmsSourcePicker("电影") }
         dockItem("戏曲") { Toast.makeText(this, "戏曲专区暂未开放：秦腔、蒲剧资源仍在进行来源合法性、直连与连续播放验证，不展示空壳内容。", Toast.LENGTH_LONG).show() }
         dockItem("YouTube") { showYouTubeHub() }
         dockItem("KTV") { Toast.makeText(this, "KTV 曲库与点歌能力仍在接入，当前不展示虚构曲库。", Toast.LENGTH_LONG).show() }
        shellDock = dock
        shell.addView(dock, LinearLayout.LayoutParams.MATCH_PARENT, dp(68))
        setContentView(shell)
        shell.post { styleRemoteControls(shell) }
        dock.getChildAt(0)?.requestFocus()
    }


    private fun showKtvCatalog() {
        val prefs = getSharedPreferences("vela_ktv", MODE_PRIVATE)
        ktvQueue.clear()
        runCatching {
            val saved = org.json.JSONArray(prefs.getString("queue", "[]") ?: "[]")
            for (i in 0 until saved.length()) {
                val item = saved.optJSONObject(i) ?: continue
                val title = item.optString("title")
                val url = item.optString("url")
                if (title.isNotBlank() && url.startsWith("https://")) ktvQueue.add(KtvQueueItem(title, url))
            }
        }
        val loading = AlertDialog.Builder(this)
            .setTitle("VELA KTV")
            .setMessage("正在读取授权曲库…")
            .setNegativeButton("关闭", null)
            .create()
        loading.show()
        io.execute {
            val songs = mutableListOf<KtvQueueItem>()
            var error: String? = null
            try {
                val connection = java.net.URL("https://vela.jiegex.workers.dev/sources/ktv.json")
                    .openConnection() as java.net.HttpURLConnection
                connection.connectTimeout = 8000
                connection.readTimeout = 10000
                connection.requestMethod = "GET"
                connection.setRequestProperty("Accept", "application/json")
                connection.inputStream.bufferedReader(Charsets.UTF_8).use { reader ->
                    val catalog = JSONObject(reader.readText())
                    val policy = catalog.optJSONObject("policy")
                    if (catalog.optInt("schemaVersion") != 1 ||
                        policy?.optBoolean("rightsRequired") != true ||
                        policy.optBoolean("onlyAuthorizedSources") != true) {
                        throw IllegalStateException("曲库版权契约校验失败")
                    }
                    val rows = catalog.optJSONArray("songs") ?: org.json.JSONArray()
                    for (i in 0 until rows.length()) {
                        val song = rows.optJSONObject(i) ?: continue
                        val rights = song.optJSONObject("rights") ?: continue
                        val url = song.optString("accompanimentUrl")
                        if (song.optInt("type", 0) == 3 || rights.optString("status") != "authorized" ||
                            rights.optString("rightsHolder").isBlank() || rights.optString("licenseType").isBlank() ||
                            rights.optString("evidenceRef").isBlank() || !url.startsWith("https://") ||
                            url.contains(".jar", true) || url.contains(".js", true)) continue
                        songs.add(KtvQueueItem(song.optString("title"), url))
                    }
                }
                connection.disconnect()
            } catch (e: Exception) { error = e.message ?: "网络读取失败" }
            runOnUiThread {
                if (isFinishing || isDestroyed) return@runOnUiThread
                loading.dismiss()
                if (error != null) {
                    AlertDialog.Builder(this).setTitle("KTV 曲库暂不可用")
                        .setMessage(error).setPositiveButton("查看点歌队列") { _, _ -> showKtvQueue() }
                        .setNegativeButton("关闭", null).show()
                } else if (songs.isEmpty()) {
                    AlertDialog.Builder(this).setTitle("KTV 曲库")
                        .setMessage("当前暂无已授权歌曲。不会生成虚构歌单或自动播放。点歌队列：${ktvQueue.size} 首。")
                        .setPositiveButton("查看点歌队列") { _, _ -> showKtvQueue() }
                        .setNegativeButton("关闭", null).show()
                } else {
                    AlertDialog.Builder(this).setTitle("选择歌曲 · 加入点歌队列")
                        .setItems(songs.map { it.title }.toTypedArray()) { _, which ->
                            ktvQueue.add(songs[which])
                            persistKtvQueue()
                            Toast.makeText(this, "已加入队列：${songs[which].title}", Toast.LENGTH_SHORT).show()
                        }.setPositiveButton("查看点歌队列") { _, _ -> showKtvQueue() }
                        .setNegativeButton("关闭", null).show()
                }
            }
        }
    }

    private fun persistKtvQueue() {
        val json = org.json.JSONArray()
        ktvQueue.forEach { item -> json.put(JSONObject().put("title", item.title).put("url", item.url)) }
        getSharedPreferences("vela_ktv", MODE_PRIVATE).edit().putString("queue", json.toString()).apply()
    }

    private fun showKtvQueue() {
        if (ktvQueue.isEmpty()) {
            AlertDialog.Builder(this).setTitle("点歌队列").setMessage("队列为空。请先从授权曲库加入歌曲。")
                .setPositiveButton("确定", null).show()
            return
        }
        val labels = ktvQueue.mapIndexed { index, item -> "${index + 1}. ${item.title}" }.toTypedArray()
        AlertDialog.Builder(this).setTitle("点歌队列 · 选择歌曲管理")
            .setItems(labels) { _, which ->
                val item = ktvQueue.getOrNull(which) ?: return@setItems
                AlertDialog.Builder(this).setTitle(item.title)
                    .setItems(arrayOf("播放这首", "上移", "下移", "从队列删除")) { _, action ->
                        when (action) {
                            0 -> {
                                ktvQueue.removeAt(which)
                                persistKtvQueue()
                                currentPlaybackTitle = item.title
                                routeInput.setText(item.url)
                                routeMetadata = emptyList()
                                livePlaybackSession = false
                                beginPlayback("KTV · ${item.title}")
                            }
                            1 -> if (which > 0) {
                                ktvQueue.removeAt(which); ktvQueue.add(which - 1, item); persistKtvQueue(); showKtvQueue()
                            }
                            2 -> if (which < ktvQueue.lastIndex) {
                                ktvQueue.removeAt(which); ktvQueue.add(which + 1, item); persistKtvQueue(); showKtvQueue()
                            }
                            3 -> { ktvQueue.removeAt(which); persistKtvQueue(); showKtvQueue() }
                        }
                    }.setNegativeButton("取消", null).show()
            }.setNeutralButton("清空队列") { _, _ -> ktvQueue.clear(); persistKtvQueue() }
            .setNegativeButton("关闭", null).show()
    }

    private fun beginPlayback(connectingTitle: String? = null) {
        playbackRequestLabel = connectingTitle?.takeIf { it.isNotBlank() }
        val parsedInput = routeInput.text.toString()
            .lineSequence()
            .map { it.trim() }
            .filter { it.startsWith("https://") || it.startsWith("http://") }
            .toList()
        if (parsedInput.isEmpty()) {
            updateStatus("请先输入至少一条 http(s) 播放地址")
            routeInput.requestFocus()
            return
        }
        if (routeMetadata.size != parsedInput.size || routeMetadata.map { it.url } != parsedInput) {
            val ua = userAgentInput.text.toString().trim().ifBlank { null }
            val ref = refererInput.text.toString().trim().ifBlank { null }
            routeMetadata = parsedInput.map { ParsedRoute(it, ua, ref, sourceId = currentSourceId) }
        }
        routeMetadata = routeMetadata.distinctBy { it.identityKey }
        val isVodSessionRequest = !livePlaybackSession && currentEpisodeIndex > 0 &&
            !currentVodId.isNullOrBlank() && !activeVodEpisodeIdentityKey.isNullOrBlank()
        routeMetadata = routeMetadata.map { route ->
            if (isVodSessionRequest) {
                val assessment = pendingVodRouteAssessments[route.url]
                route.copy(
                    isVodRoute = true,
                    vodMatchLevel = assessment?.matchLevel ?: VodContentMatchLevel.UNVERIFIED,
                    episodeIdentityKey = assessment?.episodeIdentityKey
                )
            } else route.copy(
                isVodRoute = false,
                vodMatchLevel = VodContentMatchLevel.VERIFIED_MATCH,
                episodeIdentityKey = null
            )
        }
        pendingVodRouteAssessments = emptyMap()
        val blockedRoute = routeMetadata.firstOrNull { route ->
            !NetworkCompat.isUrlAllowed(route.url, route.sourceId ?: currentSourceId)
        }
        if (blockedRoute != null) {
            updateStatus("安全策略已阻止未获逐源授权的公网或私网明文 HTTP 地址")
            routeInput.requestFocus()
            return
        }
        liveBrowserPanel?.visibility = View.GONE
        videoContainer.visibility = View.VISIBLE
        enterFullscreenPlayback()
        videoContainer.post { videoContainer.requestFocus() }

        activeRouteChannelId = currentPlaybackTitle.ifBlank { playbackRequestLabel.orEmpty() }
            .ifBlank { "direct-" + parsedInput.first() }
        // Route order is snapshotted for this session. Bandwidth/latency changes never
        // restart a stable VOD session; a new ranking applies only on the next playback.
        val inputPrimaryIdentityKey = routeMetadata.firstOrNull()?.identityKey
        val orderedRoutes = routePreferenceStore.orderParsedRoutes(activeRouteChannelId, routeMetadata)
        if (orderedRoutes.isEmpty()) {
            invalidateSession()
            releasePlayerOnly()
            updatePlaybackState(PlaybackUiState.FAILED)
            updateStatus("当前频道的线路均已被本机标记为错流；可在播放菜单中撤销拉黑")
            routeInput.requestFocus()
            return
        }
        routeMetadata = orderedRoutes
        primaryRouteIdentityKey = inputPrimaryIdentityKey
            ?.takeIf { key -> routeMetadata.any { it.identityKey == key } }
            ?: routeMetadata.firstOrNull()?.identityKey
        val parsed = routeMetadata.map { it.url }
        // A persisted manual pin remains manual across sessions; automatic primary recovery
        // must never override an explicit user choice made in an earlier session.
        manualRouteSelectedForSession = routeMetadata.firstOrNull()?.let { route ->
            routePreferenceStore.isManualRoutePinned(activeRouteChannelId, route)
        } ?: false
        activeSessionTitle = currentPlaybackTitle.ifBlank { playbackRequestLabel.orEmpty() }

        invalidateSession()
        releasePlayerOnly()
        outroAdvanceTriggered = false
        introAutoSkipSuppressed = false
        val generation = sessionGeneration
        playbackStateTransitions.reset()
        activeSessionId = UUID.randomUUID().toString()
        sessionVodEpisodeIdentityKey = activeVodEpisodeIdentityKey.takeIf { isVodSessionRequest }
        automaticFailoverCount = 0
        attemptedAutomaticRouteKeys.clear()
        pendingFailoverPositionMs = 0L
        pendingFailoverDurationMs = 0L
        pendingAutomaticFailoverHint = false
        sessionStartedAtMs = System.currentTimeMillis()
        diagnostics.log(activeSessionId!!, "SESSION_START", "routes=${parsed.size}")
        routes = parsed
        routeIndex = 0
        routeList.adapter = remoteListAdapter(routeMetadata.mapIndexed { index, route ->
            val matchLabel = if (route.isVodRoute) " · ${route.vodMatchLevel.displayLabel}" else ""
            "${if (route.identityKey == primaryRouteIdentityKey) "主源" else "备用源"} · 线路${index + 1}${route.latencyMs?.let { " · ${it}ms" } ?: ""}$matchLabel  ${route.url.take(42)}"
        })
        routeList.setOnItemClickListener { _, _, index, _ -> selectPlaybackRoute(index, "用户手动选择线路") }

        // Resolve the network client and request headers from the selected ParsedRoute.
        // This keeps per-source network policy attached after channels are merged across subscriptions.
        val dataSourceFactory = DefaultDataSource.Factory(this, DataSource.Factory {
            val routeInfo = routeMetadata.getOrNull(routeIndex)
            val headers = linkedMapOf<String, String>().apply {
                routeInfo?.userAgent?.takeIf { it.isNotBlank() }?.let { put("User-Agent", it) }
                routeInfo?.referer?.takeIf { it.isNotBlank() }?.let { put("Referer", it) }
                routeInfo?.authorization?.takeIf { it.isNotBlank() }?.let { put("Authorization", it) }
            }
            OkHttpDataSource.Factory(NetworkCompat.httpClient(routeInfo?.sourceId ?: currentSourceId))
                .setDefaultRequestProperties(headers)
                .createDataSource()
        })
        val mediaSourceFactory = DefaultMediaSourceFactory(dataSourceFactory)
        // Smart buffering: 16 MiB is the starting target, not a fixed memory ceiling.
        // Live streams prioritize low latency; on-demand playback gets a deeper time buffer.
        val activityManager = getSystemService(ACTIVITY_SERVICE) as android.app.ActivityManager
        val memoryInfo = android.app.ActivityManager.MemoryInfo()
        activityManager.getMemoryInfo(memoryInfo)
        val availableMb = memoryInfo.availMem / (1024L * 1024L)
        val totalMb = memoryInfo.totalMem / (1024L * 1024L)
        val lowRamDevice = activityManager.isLowRamDevice
        val cpuCores = Runtime.getRuntime().availableProcessors()
        val sdkLevel = android.os.Build.VERSION.SDK_INT
        val has64BitAbi = android.os.Build.SUPPORTED_ABIS.any { it.contains("64") }
        // Broad capability tiers: no device-model allow/deny lists; runtime resources decide.
        val performanceTier = when {
            lowRamDevice || totalMb < 1536L || availableMb < 128L -> "entry"
            totalMb < 3072L || availableMb < 256L || cpuCores < 4 -> "mainstream"
            totalMb >= 4096L && availableMb >= 512L && cpuCores >= 4 && has64BitAbi -> "high"
            else -> "balanced"
        }
        // Playback probing has its own resource policy; it is deliberately independent
        // from DeviceProfile.renderTier and all UI visual-quality settings.
        val lowResourcePlayback = LowResourcePlaybackPolicy.isLowResource(
            lowRamDevice, totalMb, availableMb, cpuCores
        )
        val sourceProbeConcurrency = LowResourcePlaybackPolicy.maxConcurrentProbes(lowResourcePlayback)
        // UI hardware tier never reduces playback buffers: 16 MiB is the shared dynamic starting target.
        val targetBufferBytes = 16 * 1024 * 1024
        val isLivePlayback = livePlaybackSession
        val loadControl = AdaptiveLoadControl(this, isLivePlayback, targetBufferBytes, performanceTier)
        diagnostics.log(activeSessionId!!, "SMART_BUFFER",
            "mode=" + (if (isLivePlayback) "live" else "vod") + ", tier=" + performanceTier +
                ", targetMiB=" + (targetBufferBytes / (1024 * 1024)) + ", availableMiB=" + availableMb +
                ", totalMiB=" + totalMb + ", lowRam=" + lowRamDevice + ", cores=" + cpuCores +
                ", sdk=" + sdkLevel + ", abi64=" + has64BitAbi +
                ", lowResourcePlayback=" + lowResourcePlayback + ", sourceProbeConcurrency=" + sourceProbeConcurrency)
        val meter = DefaultBandwidthMeter.Builder(this).build()
        bandwidthMeter = meter
        val exo = ExoPlayer.Builder(this)
            .setBandwidthMeter(meter)
            .setLoadControl(loadControl)
            .setMediaSourceFactory(mediaSourceFactory)
            .build()
        player = exo
        attachVideoOutput(exo)
        exo.addAnalyticsListener(object : AnalyticsListener {
            override fun onVideoDecoderInitialized(
                eventTime: AnalyticsListener.EventTime,
                decoderName: String,
                initializedTimestampMs: Long,
                initializationDurationMs: Long
            ) {
                activeVideoDecoderName = decoderName
            }
        })
        exo.addListener(object : Player.Listener {
            override fun onRenderedFirstFrame() {
                if (generation != sessionGeneration || activeSessionId == null) return
                firstFrameRendered = true
                routeMetadata.getOrNull(routeIndex)?.let { route -> routePreferenceStore.rememberSuccess(activeRouteChannelId, route, manualRouteSelectedForSession) }
                if (livePlaybackSession) {
                    recordSuccessfulLiveChannel(activeSessionTitle)
                    autoStartInProgress = false
                    autoStartFallbackQueue.clear()
                } else currentSourceId?.let { sourceId -> getSharedPreferences("vela_vod_preferences", MODE_PRIVATE).edit().putString("preferred_source_id", sourceId).apply() }
                updatePlaybackState(PlaybackUiState.PLAYING)
                val restoredHistoryPosition = pendingResumePositionMs > 0L
                if (restoredHistoryPosition) {
                    exo.seekTo(pendingResumePositionMs)
                    pendingResumePositionMs = 0L
                }
                val failoverPosition = pendingFailoverPositionMs
                val previousDuration = pendingFailoverDurationMs
                pendingFailoverPositionMs = 0L
                pendingFailoverDurationMs = 0L
                val recoveryHints = mutableListOf<String>()
                if (pendingAutomaticFailoverHint) {
                    pendingAutomaticFailoverHint = false
                    recoveryHints += "原线路异常，已切换备用线路"
                }
                if (!restoredHistoryPosition && failoverPosition > 0L && previousDuration > 0L) {
                    val replacementDuration = exo.duration
                    if (replacementDuration > 0L) {
                        if (VodSourceMatchPolicy.shouldRestartFromBeginning(previousDuration, replacementDuration)) {
                            recoveryHints += "备用版本片长不同，已从片头重新播放"
                        } else {
                            exo.seekTo(failoverPosition.coerceAtMost((replacementDuration - 1L).coerceAtLeast(0L)))
                        }
                    }
                }
                if (recoveryHints.isNotEmpty()) showPlaybackHint(recoveryHints.joinToString("\n"))
                cancelFirstFrameTimeout()
                diagnostics.log(activeSessionId!!, "FIRST_FRAME", "role=${activeRouteIdentity?.role};engine=MEDIA3;route=${routeIndex + 1}", System.currentTimeMillis() - sessionStartedAtMs)
                if (sessionVodEpisodeIdentityKey == null) schedulePrimaryRecovery(generation)
                startProgressRecorder()
                maybeSkipIntro(exo)
                showStoredDanmakuForCurrentEpisode()
                updateStatus("真实首帧成功 · ${activeRouteRoleLabel()} · Media3 · 线路 ${routeIndex + 1}/${routes.size}" + routeMetadata.getOrNull(routeIndex)?.latencyMs?.let { " · ${it}ms" }.orEmpty())
            }

            override fun onPositionDiscontinuity(
                oldPosition: Player.PositionInfo,
                newPosition: Player.PositionInfo,
                reason: Int
            ) {
                if (generation != sessionGeneration || reason != Player.DISCONTINUITY_REASON_SEEK || currentEpisodeIndex <= 0) return
                val marker = episodeSkipStore.get(currentPlaybackTitle, currentPlaybackYear)
                val autoTarget = pendingAutoIntroSeekTargetMs
                if (autoTarget != null && newPosition.positionMs == autoTarget) {
                    pendingAutoIntroSeekTargetMs = null
                    return
                }
                if (EpisodeSkipPolicy.shouldSuppressIntroAfterSeek(newPosition.positionMs, marker.introEndMs)) {
                    introAutoSkipSuppressed = true
                }
            }

            override fun onPlaybackStateChanged(playbackState: Int) {
                if (generation != sessionGeneration || activeSessionId == null) return
                when (playbackState) {
                    Player.STATE_BUFFERING -> updatePlaybackState(PlaybackUiState.BUFFERING)
                    Player.STATE_READY -> if (firstFrameRendered) updatePlaybackState(PlaybackUiState.PLAYING)
                    Player.STATE_IDLE -> updatePlaybackState(if (activeRouteIdentity?.role == RouteRole.BACKUP) PlaybackUiState.SWITCHING else PlaybackUiState.CONNECTING)
                }
            }

            override fun onIsPlayingChanged(isPlaying: Boolean) {
                if (generation != sessionGeneration || activeSessionId == null) return
                if (isPlaying && firstFrameRendered) schedulePrimaryRecovery(generation)
                else if (!isPlaying) cancelPrimaryRecovery()
            }

            override fun onPlayerError(error: PlaybackException) {
                if (generation != sessionGeneration || activeSessionId == null) return
                updatePlaybackState(PlaybackUiState.RECOVERING)
                val detail = error.message ?: error.cause?.message ?: error.errorCodeName
                diagnostics.log(activeSessionId!!, "PLAYER_ERROR", "${error.errorCodeName}: $detail")
                if (usingMpvFallback) {
                    failMpvFallback(generation, "libmpv 接管后仍然失败：$detail")
                } else if (error.errorCodeName.contains("DECODING") || error.errorCodeName.contains("RENDERER")) {
                    // Prefer another channel line first; reserve libmpv for the last viable line.
                    if (routeIndex < routes.lastIndex) {
                        switchToNextRoute(generation, "Media3 解码失败 [${error.errorCodeName}]：$detail")
                    } else {
                        startMpvFallback(generation, "Media3 解码失败 [${error.errorCodeName}]：$detail")
                    }
                } else {
                    // HTTP 404, connection, timeout and other I/O failures should fail over immediately.
                    switchToNextRoute(generation, "线路连接失败 [${error.errorCodeName}]：$detail")
                }
            }
        })
        startRoute(generation)
    }

    private fun startRoute(generation: Long) {
        if (generation != sessionGeneration || activeSessionId == null) return
        cancelPrimaryRecovery()
        stopMpvFallback()
        if (routeIndex !in routes.indices) {
            updatePlaybackState(PlaybackUiState.FAILED)
            if (livePlaybackSession && autoStartInProgress && autoStartFallbackQueue.isNotEmpty()) {
                val fallback = autoStartFallbackQueue.removeAt(0)
                updateStatus("首选频道未能显示首帧，自动回退到：" + fallback.channel.name)
                releasePlayerOnly()
                activeSessionId = null
                playLiveChannel(fallback.channel, fallback.sourceId, isAutoStartFallback = true)
                return
            }
            autoStartInProgress = false
            autoStartFallbackQueue.clear()
            updateStatus("所有线路均未能播放，请检查源地址或网络")
            releasePlayerOnly()
            activeSessionId = null
            restoreLiveHome()
            return
        }

        firstFrameRendered = false
        outroAdvanceTriggered = false
        cancelFirstFrameTimeout()
        val url = routes[routeIndex]
        val routeInfo = routeMetadata.getOrNull(routeIndex)
        activeRouteIdentity = buildActiveRouteIdentity(routeMetadata, routeIndex, PlaybackEngineKind.MEDIA3, primaryRouteIdentityKey)
        // Keep session history and source preferences aligned with the actual selected failover route.
        currentSourceId = routeInfo?.sourceId ?: currentSourceId
        routeStatusControl?.text = activeRouteRoleLabel() + " · 线路${routeIndex + 1}" +
            (routeInfo?.latencyMs?.let { " · ${it}ms" } ?: "") +
            if (routeIndex == 0) " · 极速" else ""
        updatePlaybackState(if (activeRouteIdentity?.role == RouteRole.BACKUP) PlaybackUiState.SWITCHING else PlaybackUiState.CONNECTING)
        updateStatus(playbackRequestLabel?.let { "正在连接播放：$it · ${activeRouteRoleLabel()} ${routeIndex + 1}/${routes.size}" }
            ?: "正在准备${activeRouteRoleLabel()} ${routeIndex + 1}/${routes.size} …")
        val exo = player ?: return
        exo.stop()
        exo.clearMediaItems()
        attachVideoOutput(exo)
        val mediaItemBuilder = MediaItem.Builder().setUri(url)
        externalSubtitleUri?.let { subtitleUri ->
            val path = subtitleUri.lastPathSegment.orEmpty().lowercase()
            val mime = if (path.endsWith(".ass") || path.endsWith(".ssa")) "text/x-ssa" else "application/x-subrip"
            val subtitle = MediaItem.SubtitleConfiguration.Builder(subtitleUri)
                .setMimeType(mime)
                .setLanguage("und")
                .setSelectionFlags(androidx.media3.common.C.SELECTION_FLAG_DEFAULT)
                .build()
            mediaItemBuilder.setSubtitleConfigurations(listOf(subtitle))
        }
        exo.setMediaItem(mediaItemBuilder.build())
        exo.prepare()
        exo.playWhenReady = true

        // READY or audio playback is not success: only onRenderedFirstFrame clears this guard.
        val expectedRoute = routeIndex
        val timeout = Runnable {
            if (generation == sessionGeneration && activeSessionId != null &&
                routeIndex == expectedRoute && !firstFrameRendered) {
                // Try alternate routes first; hand over to libmpv only after the final route.
                if (routeIndex < routes.lastIndex) {
                    switchToNextRoute(generation, "4 秒内未收到真实视频首帧（黑屏/有声无画）")
                } else {
                    startMpvFallback(generation, "4 秒内未收到真实视频首帧，最后线路改用 libmpv")
                }
            }
        }
        firstFrameTimeout = timeout
        handler.postDelayed(timeout, FIRST_FRAME_TIMEOUT_MS)
    }

    private fun startMpvFallback(generation: Long, reason: String) {
        if (generation != sessionGeneration || activeSessionId == null) return
        val routeSourceId = routeMetadata.getOrNull(routeIndex)?.sourceId ?: currentSourceId
        if (NetworkCompat.isWebDavSource(routeSourceId)) {
            diagnostics.log(activeSessionId!!, "MPV_FALLBACK_BLOCKED", "WebDAV fallback requires per-hop LAN redirect validation; sourceId=$routeSourceId")
            failMpvFallback(generation, "WebDAV 线路仅允许受控 Media3 网络链路；已安全阻止未经逐跳校验的 libmpv 重定向")
            return
        }
        updatePlaybackState(PlaybackUiState.RECOVERING)
        if (usingMpvFallback) {
            failMpvFallback(generation, "libmpv 软解也未能出画")
            return
        }
        cancelFirstFrameTimeout()
        // A new libmpv route must earn its own real first-frame signal; never inherit
        // the previous Media3 or libmpv route's rendered-frame state.
        firstFrameRendered = false
        usingMpvFallback = true
        activeRouteIdentity = buildActiveRouteIdentity(routeMetadata, routeIndex, PlaybackEngineKind.LIBMPV, primaryRouteIdentityKey)
        diagnostics.log(activeSessionId!!, "MPV_FALLBACK_START", reason + "; role=${activeRouteIdentity?.role}; engine=LIBMPV")
        player?.let { exo ->
            runCatching { exo.pause(); exo.stop(); exo.clearVideoSurface() }
        }
        videoContainer.removeAllViews()
        val fallback = MpvFallbackView(
            this,
            onVideoReady = {
                if (generation == sessionGeneration && activeSessionId != null && usingMpvFallback) {
                    firstFrameRendered = true
                    routeMetadata.getOrNull(routeIndex)?.let { route -> routePreferenceStore.rememberSuccess(activeRouteChannelId, route, manualRouteSelectedForSession) }
                    if (livePlaybackSession) {
                        recordSuccessfulLiveChannel(currentPlaybackTitle)
                        autoStartInProgress = false
                        autoStartFallbackQueue.clear()
                    } else currentSourceId?.let { sourceId -> getSharedPreferences("vela_vod_preferences", MODE_PRIVATE).edit().putString("preferred_source_id", sourceId).apply() }
                    updatePlaybackState(PlaybackUiState.PLAYING)
                    if (pendingResumePositionMs > 0L) { mpvFallbackView?.seekTo(pendingResumePositionMs); pendingResumePositionMs = 0L }
                    mpvFallbackTimeout?.let(handler::removeCallbacks)
                    mpvFallbackTimeout = null
                    diagnostics.log(activeSessionId!!, "MPV_FIRST_FRAME", "role=${activeRouteIdentity?.role}; engine=LIBMPV; route=${routeIndex + 1}; signals=VIDEO_RECONFIG+PLAYBACK_RESTART+TICK(frame-displayed)")
                    schedulePrimaryRecovery(generation)
                    if (currentEpisodeIndex > 0) {
                        val marker = episodeSkipStore.get(currentPlaybackTitle, currentPlaybackYear)
                        if (marker.introEndMs > 0) mpvFallbackView?.seekTo(marker.introEndMs)
                        showStoredDanmakuForCurrentEpisode()
                    }
                    updateStatus("真实首帧已显示 · ${activeRouteRoleLabel()} · libmpv 接管 · 线路 ${routeIndex + 1}/${routes.size}")
                }
            },
            onPlaybackError = { detail -> failMpvFallback(generation, detail) },
            onPositionChanged = { positionMs ->
                if (generation == sessionGeneration && currentEpisodeIndex > 0) {
                    if (System.currentTimeMillis() - lastHistorySavedAtMs >= 10_000L) {
                        watchHistory.save(currentPlaybackTitle, currentPlaybackYear, currentEpisodeIndex,
                            positionMs, null, currentSourceId, currentVodId)
                        runOnUiThread { refreshHomeShelves() }
                        lastHistorySavedAtMs = System.currentTimeMillis()
                    }
                    if (!outroAdvanceTriggered && !livePlaybackSession) {
                        val marker = episodeSkipStore.get(currentPlaybackTitle, currentPlaybackYear)
                        val durationMs = mpvFallbackView?.durationMs() ?: 0L
                        val remainingMs = marker.outroRemainingFor(durationMs)
                        if (EpisodeSkipPolicy.shouldAdvance(positionMs, durationMs, remainingMs, livePlaybackSession)) {
                            activeSessionId?.let { advanceToNextEpisode(generation, it) }
                        }
                    }
                }
            }
        )
        mpvFallbackView = fallback
        videoContainer.addView(fallback, FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT))
        attachPlaybackOverlays()
        try {
            fallback.initialize()
            val routeInfo = routeMetadata.getOrNull(routeIndex)
            val mpvUrl = routes.getOrNull(routeIndex) ?: routeInput.text.toString()
            check(NetworkCompat.isUrlAllowed(mpvUrl, routeInfo?.sourceId ?: currentSourceId)) {
                "libmpv 已拒绝未获逐源授权的 HTTP 地址"
            }
            fallback.play(mpvUrl,
                routeInfo?.userAgent.orEmpty(), routeInfo?.referer.orEmpty(), routeInfo?.authorization.orEmpty(),
                routeInfo?.sourceId ?: currentSourceId)
            subtitleTempFile?.takeIf { it.isFile }?.let { fallback.replaceExternalSubtitle(it.absolutePath, subtitleDelayMs) }
            val timeout = Runnable {
                if (generation == sessionGeneration && usingMpvFallback && !firstFrameRendered) {
                    failMpvFallback(generation, "libmpv 8 秒内未能渲染视频帧")
                }
            }
            mpvFallbackTimeout = timeout
            handler.postDelayed(timeout, 8_000L)
        } catch (failure: Throwable) {
            failMpvFallback(generation, "libmpv 初始化失败：${failure.message}")
        }
    }

    private fun failMpvFallback(generation: Long, reason: String) {
        if (generation != sessionGeneration || activeSessionId == null) return
        diagnostics.log(activeSessionId!!, "MPV_FALLBACK_FAILED", reason)
        stopMpvFallback()
        switchToNextRoute(generation, reason)
    }

    private fun stopMpvFallback() {
        mpvFallbackTimeout?.let(handler::removeCallbacks)
        mpvFallbackTimeout = null
        mpvFallbackView?.let { view ->
            runCatching { view.stopPlayback() }
            runCatching { view.release() }
            videoContainer.removeView(view)
        }
        mpvFallbackView = null
        usingMpvFallback = false
    }

    private fun selectPlaybackRoute(index: Int, reason: String) {
        if (activeSessionId == null || index !in routes.indices) return
        cancelPrimaryRecovery()
        manualRouteSelectedForSession = true
        if (index == routeIndex) {
            if (firstFrameRendered) {
                routeMetadata.getOrNull(routeIndex)?.let { route ->
                    routePreferenceStore.rememberSuccess(activeRouteChannelId, route, manual = true)
                }
            }
            diagnostics.log(activeSessionId!!, "ROUTE_MANUAL_PIN", "$reason -> ${index + 1}")
            routeList.setSelection(index)
            return
        }
        routeIndex = index
        routeList.setSelection(index)
        diagnostics.log(activeSessionId!!, "ROUTE_MANUAL_SELECT", "$reason -> ${index + 1}")
        startRoute(sessionGeneration)
    }

    private fun showTrackPicker() {
        if (usingMpvFallback) {
            val actions = listOf<() -> Unit>(
                { mpvFallbackView?.cycleTrack("audio") },
                { mpvFallbackView?.cycleTrack("sub") },
                { openExternalSubtitlePicker() },
                { mpvFallbackView?.setSubtitleFontSize(48) },
                { mpvFallbackView?.setSubtitleFontSize(34) },
                { adjustSubtitleDelay(500L) },
                { adjustSubtitleDelay(-500L) },
                {
                    externalSubtitleUri = null
                    subtitleSourceUri = null
                    mpvFallbackView?.clearExternalSubtitle()
                }
            )
            AlertDialog.Builder(this).setTitle("libmpv · 字幕 / 音轨")
                .setItems(arrayOf("切换下一音轨", "切换下一字幕", "加载外挂字幕（.srt / .ass）",
                    "字幕字号 +", "字幕字号 −", "字幕延迟 +0.5 秒", "字幕延迟 −0.5 秒", "关闭外挂字幕")) { _, which ->
                    actions[which].invoke()
                }.setNegativeButton("关闭", null).show().also { styleDialog(it) }
            return
        }
        val exo = player ?: return
        val labels = mutableListOf<String>()
        val applyActions = mutableListOf<() -> Unit>()
        exo.currentTracks.groups.forEach { group ->
            val trackType = group.type
            if (trackType == androidx.media3.common.C.TRACK_TYPE_TEXT ||
                trackType == androidx.media3.common.C.TRACK_TYPE_AUDIO) {
                for (trackIndex in 0 until group.length) {
                    val format = group.getTrackFormat(trackIndex)
                    val typeName = if (trackType == androidx.media3.common.C.TRACK_TYPE_TEXT) "内嵌字幕" else "音轨"
                    val language = format.language?.takeIf { it.isNotBlank() } ?: "未知语言"
                    val description = format.label?.takeIf { it.isNotBlank() } ?: language
                    labels += "$typeName · $description"
                    applyActions += {
                        val override = androidx.media3.common.TrackSelectionOverride(group.mediaTrackGroup, listOf(trackIndex))
                        exo.trackSelectionParameters = exo.trackSelectionParameters.buildUpon().addOverride(override).build()
                    }
                }
            }
        }
        labels += "加载外挂字幕（.srt / .ass）"; applyActions += { openExternalSubtitlePicker() }
        labels += "字幕字号 +"; applyActions += {
            subtitleTextSize = (subtitleTextSize + 0.005f).coerceAtMost(0.09f)
            subtitleView?.setFractionalTextSize(subtitleTextSize)
        }
        labels += "字幕字号 −"; applyActions += {
            subtitleTextSize = (subtitleTextSize - 0.005f).coerceAtLeast(0.025f)
            subtitleView?.setFractionalTextSize(subtitleTextSize)
        }
        labels += "字幕延迟 +0.5 秒"; applyActions += { adjustSubtitleDelay(500L) }
        labels += "字幕延迟 −0.5 秒"; applyActions += { adjustSubtitleDelay(-500L) }
        labels += "字幕延迟重置"; applyActions += { adjustSubtitleDelay(0L, reset = true) }
        labels += "关闭外挂字幕"; applyActions += {
            externalSubtitleUri = null
            startRoute(sessionGeneration)
        }
        AlertDialog.Builder(this).setTitle("字幕 / 音轨")
            .setItems(labels.toTypedArray()) { _, which -> applyActions[which].invoke() }
            .setNegativeButton("关闭", null).show().also { styleDialog(it) }
    }

    private fun openExternalSubtitlePicker() {
        val intent = android.content.Intent(android.content.Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(android.content.Intent.CATEGORY_OPENABLE)
            type = "*/*"
            putExtra(android.content.Intent.EXTRA_MIME_TYPES, arrayOf("application/x-subrip", "text/x-ssa", "text/plain"))
            addFlags(android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION or android.content.Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
        }
        startActivityForResult(intent, REQUEST_SUBTITLE)
    }

    @Deprecated("Legacy callback retained for API 21 compatibility")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: android.content.Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode != REQUEST_SUBTITLE || resultCode != Activity.RESULT_OK) return
        val uri = data?.data ?: return
        runCatching {
            contentResolver.takePersistableUriPermission(uri, android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        subtitleSourceUri = uri
        subtitleDelayMs = 0L
        applySubtitleOffset(reset = true)
    }

    private fun adjustSubtitleDelay(deltaMs: Long, reset: Boolean = false) {
        subtitleDelayMs = if (reset) 0L else (subtitleDelayMs + deltaMs).coerceIn(-10_000L, 10_000L)
        if (usingMpvFallback && subtitleSourceUri == null) mpvFallbackView?.setSubtitleDelay(subtitleDelayMs)
        else applySubtitleOffset(reset = reset)
        Toast.makeText(this, "字幕时间轴：${subtitleDelayMs}ms", Toast.LENGTH_SHORT).show()
    }

    private fun applySubtitleOffset(reset: Boolean = false) {
        val source = subtitleSourceUri ?: return
        io.execute {
            val result = runCatching {
                val bytes = contentResolver.openInputStream(source)?.use { stream ->
                    val output = java.io.ByteArrayOutputStream()
                    val buffer = ByteArray(8192)
                    var total = 0
                    while (true) {
                        val count = stream.read(buffer)
                        if (count < 0) break
                        total += count
                        require(total <= 4 * 1024 * 1024) { "字幕文件超过 4 MB，已拒绝加载" }
                        output.write(buffer, 0, count)
                    }
                    output.toByteArray()
                } ?: error("无法读取外挂字幕")
                val original = String(bytes, Charsets.UTF_8).removePrefix("\uFEFF")
                val ext = source.lastPathSegment.orEmpty().substringAfterLast('.', "srt").lowercase().let {
                    if (it == "ass" || it == "ssa") it else "srt"
                }
                val shifted = if (reset || subtitleDelayMs == 0L) original else shiftSubtitleTimeline(original, ext, subtitleDelayMs)
                val dir = java.io.File(cacheDir, "subtitles").apply { mkdirs() }
                val file = java.io.File(dir, "vela-subtitle-${System.currentTimeMillis()}.$ext")
                file.writeText(shifted, Charsets.UTF_8)
                // Bound temporary subtitle artifacts during long sessions (retain newest ten).
                dir.listFiles()?.filter { it.isFile && it != file }
                    ?.sortedByDescending { it.lastModified() }
                    ?.drop(9)?.forEach { runCatching { it.delete() } }
                file
            }
            runOnUiThread {
                result.onSuccess { file ->
                    subtitleTempFile = file
                    externalSubtitleUri = android.net.Uri.fromFile(file)
                    if (usingMpvFallback) mpvFallbackView?.replaceExternalSubtitle(file.absolutePath, 0L)
                    else if (activeSessionId != null) startRoute(sessionGeneration)
                    Toast.makeText(this, "外挂字幕已加载 · 时间轴 ${subtitleDelayMs}ms", Toast.LENGTH_SHORT).show()
                }.onFailure { Toast.makeText(this, "字幕加载失败：${it.message}", Toast.LENGTH_LONG).show() }
            }
        }
    }

    private fun shiftSubtitleTimeline(text: String, extension: String, offsetMs: Long): String {
        return if (extension == "ass" || extension == "ssa") {
            val time = Regex("""(?<!\d)(\d{1,2}):(\d{2}):(\d{2})\.(\d{2})(?!\d)""")
            text.lineSequence().joinToString("\n") { line ->
                if (!line.startsWith("Dialogue:", true)) line else
                    time.replace(line) { match ->
                        val ms = (((match.groupValues[1].toLong() * 3600 + match.groupValues[2].toLong() * 60 +
                            match.groupValues[3].toLong()) * 1000) + match.groupValues[4].toLong() * 10 + offsetMs)
                            .coerceAtLeast(0L)
                        val hours = ms / 3_600_000
                        val minutes = (ms / 60_000) % 60
                        val seconds = (ms / 1000) % 60
                        val centiseconds = (ms % 1000) / 10
                        String.format(java.util.Locale.ROOT, "%d:%02d:%02d.%02d", hours, minutes, seconds, centiseconds)
                    }
            }
        } else {
            val time = Regex("""(\d{2}):(\d{2}):(\d{2})[,.](\d{3})""")
            time.replace(text) { match ->
                val ms = (((match.groupValues[1].toLong() * 3600 + match.groupValues[2].toLong() * 60 +
                    match.groupValues[3].toLong()) * 1000) + match.groupValues[4].toLong() + offsetMs)
                    .coerceAtLeast(0L)
                val hours = ms / 3_600_000
                val minutes = (ms / 60_000) % 60
                val seconds = (ms / 1000) % 60
                val millis = ms % 1000
                String.format(java.util.Locale.ROOT, "%02d:%02d:%02d,%03d", hours, minutes, seconds, millis)
            }
        }
    }
    private fun toggleGeekPanel() {
        geekPanelVisible = !geekPanelVisible
        geekPanel?.visibility = if (geekPanelVisible) View.VISIBLE else View.GONE
        if (geekPanelVisible) {
            routeList.requestFocus()
        } else {
            val fallback = if (activeSessionId != null) videoContainer else (shellDock as? ViewGroup)?.getChildAt(0)
            fallback?.requestFocus()
        }
        Toast.makeText(this, if (geekPanelVisible) "工程参数面板已展开" else "工程参数面板已折叠", Toast.LENGTH_SHORT).show()
    }

    private fun handleEngineeringUnlock(keyCode: Int): Boolean {
        val now = android.os.SystemClock.uptimeMillis()
        if (now - engineeringUnlockLastAtMs > 5_000L) engineeringUnlockIndex = 0
        engineeringUnlockLastAtMs = now
        val expected = engineeringUnlockSequence[engineeringUnlockIndex]
        if (keyCode == expected) {
            engineeringUnlockIndex += 1
            if (engineeringUnlockIndex == engineeringUnlockSequence.size) {
                engineeringUnlockIndex = 0
                toggleGeekPanel()
                return true
            }
            return false
        }
        engineeringUnlockIndex = if (keyCode == engineeringUnlockSequence[0]) 1 else 0
        return false
    }

    private fun showGeekPanelInfo() {
        val bps = bandwidthMeter?.bitrateEstimate ?: -1L
        val speed = if (bps > 0) String.format(java.util.Locale.ROOT, "%.2f Mbps", bps / 1_000_000.0) else "采样中"
        val engine = if (usingMpvFallback) "libmpv · 软件解码" else "Media3 · 硬解优先"
        val decoder = activeVideoDecoderName
        val session = activeSessionId?.takeLast(8) ?: "未锁定"
        val details = "内核：$engine\n解码器：$decoder\n实时带宽估算：$speed\n线路：${if (routes.isEmpty()) 0 else routeIndex + 1}/${routes.size}\nUser-Agent：${userAgentInput.text.toString().ifBlank { "播放器默认" }}\nReferer：${refererInput.text.toString().ifBlank { "未设置" }}\n会话锁：${if (activeSessionId != null) "已锁定 · $session" else "未锁定"}"
        AlertDialog.Builder(this).setTitle("极客播放参数").setMessage(details)
            .setPositiveButton("折叠 / 展开面板") { _, _ -> toggleGeekPanel() }
            .setNegativeButton("关闭", null).show().also { styleDialog(it) }
    }

    private fun showPlaybackMenu() {
        if (activeSessionId == null) return
        val items = mutableListOf("选择播放线路", "将当前线路标记为错流", "撤销当前频道的线路拉黑")
        val actions = mutableListOf<() -> Unit>({ showRoutePicker() }, { blockCurrentRoute() }, { showBlockedRouteManager() })
        if (currentEpisodeIndex > 0) {
            items += "设为片头结束点"; actions += { setCurrentIntroMarker() }
            items += "清除片头记忆"; actions += { episodeSkipStore.clearIntro(currentPlaybackTitle, currentPlaybackYear); Toast.makeText(this, "片头记忆已清除", Toast.LENGTH_SHORT).show() }
            items += "设为片尾剩余时间"; actions += { setCurrentOutroMarker() }
            items += "清除片尾记忆"; actions += { episodeSkipStore.clearOutro(currentPlaybackTitle, currentPlaybackYear); Toast.makeText(this, "片尾记忆已清除", Toast.LENGTH_SHORT).show() }
            items += "重置本剧全部跳过记忆"; actions += { episodeSkipStore.reset(currentPlaybackTitle, currentPlaybackYear); Toast.makeText(this, "本剧跳过记忆已重置", Toast.LENGTH_SHORT).show() }
        }
        items += "字幕 / 音轨设置"; actions += { showTrackPicker() }
        items += if (danmakuEnabled) "关闭弹幕" else "开启弹幕"; actions += { toggleDanmaku() }
        items += "弹幕透明度 +"; actions += { setDanmakuAlpha(danmakuAlpha + 0.1f) }
        items += "弹幕透明度 −"; actions += { setDanmakuAlpha(danmakuAlpha - 0.1f) }
        items += "弹幕显示区域"; actions += { cycleDanmakuRegion() }
        items += "手机扫码发送弹幕"; actions += { startQrSourceTransfer() }
        AlertDialog.Builder(this).setTitle("JIEGEX-VELA 播放控制")
            .setItems(items.toTypedArray()) { _, which -> actions[which].invoke() }
            .setNegativeButton("关闭", null)
            .show().also { styleDialog(it) }
    }

    private fun blockCurrentRoute() {
        cancelPrimaryRecovery()
        val route = routeMetadata.getOrNull(routeIndex) ?: return
        if (activeRouteChannelId.isBlank()) return
        routePreferenceStore.blockRoute(activeRouteChannelId, route, "用户确认该频道线路为错流")
        routePreferenceStore.clearManualLock(activeRouteChannelId)
        activeSessionId?.let { diagnostics.log(it, "ROUTE_BLOCKED", routePreferenceStore.routeHashForDisplay(route).take(16)) }
        pendingResumePositionMs = player?.currentPosition?.coerceAtLeast(0L) ?: 0L
        manualRouteSelectedForSession = false
        val remaining = routePreferenceStore.orderParsedRoutes(
            activeRouteChannelId, routeMetadata.filterNot { it.identityKey == route.identityKey }
        )
        if (remaining.isNotEmpty()) {
            if (remaining.none { it.identityKey == primaryRouteIdentityKey }) {
                primaryRouteIdentityKey = remaining.firstOrNull()?.identityKey
            }
            routeMetadata = remaining
            routes = remaining.map { it.url }
            routeIndex = 0
            routeList.adapter = remoteListAdapter(routeMetadata.mapIndexed { index, item ->
                (if (item.identityKey == primaryRouteIdentityKey) "主源" else "备用源") + " · 线路" + (index + 1) + "  " + item.url.take(42)
            })
            startRoute(sessionGeneration)
        } else {
            Toast.makeText(this, "已按当前频道 + 当前线路精准拉黑；可随时撤销。当前画面继续播放。", Toast.LENGTH_LONG).show()
        }
    }

    private fun showBlockedRouteManager() {
        if (activeRouteChannelId.isBlank()) return
        val records = routePreferenceStore.blockedRoutes(activeRouteChannelId)
        if (records.isEmpty()) {
            Toast.makeText(this, "当前频道没有已拉黑线路", Toast.LENGTH_SHORT).show()
            return
        }
        val labels = records.mapIndexed { index, record ->
            (index + 1).toString() + ". " + record.routeHash.take(12) + " · " + record.reason
        }.toTypedArray()
        AlertDialog.Builder(this).setTitle("撤销当前频道的错流拉黑")
            .setItems(labels) { _, which ->
                records.getOrNull(which)?.let { record ->
                    if (routePreferenceStore.unblockRoute(activeRouteChannelId, record.routeHash)) {
                        Toast.makeText(this, "已撤销该线路拉黑；下次播放可重新尝试", Toast.LENGTH_SHORT).show()
                    }
                }
            }.setNegativeButton("关闭", null).show().also { styleDialog(it) }
    }

    private fun showRoutePicker() {
        if (activeSessionId == null || routes.isEmpty()) return
        AlertDialog.Builder(this)
            .setTitle("选择播放线路 · ${routes.size} 条")
            .setSingleChoiceItems(routes.mapIndexed { index, url ->
                val route = routeMetadata.getOrNull(index)
                val matchLabel = if (route?.isVodRoute == true) " · ${route.vodMatchLevel.displayLabel}" else ""
                "${if (index == routeIndex) "● " else ""}${if (route?.identityKey == primaryRouteIdentityKey) "主源" else "备用源"} · ${index + 1}$matchLabel. ${url.take(76)}"
            }.toTypedArray(), routeIndex) { dialog, which ->
                selectPlaybackRoute(which, "菜单手动切换")
                dialog.dismiss()
            }
            .setNegativeButton("关闭", null)
            .show().also { styleDialog(it) }
    }

    private fun queueRemoteRouteStep() {
        if (routes.size < 2 || activeSessionId == null) return
        val base = if (pendingZapIndex >= 0) pendingZapIndex else routeIndex
        pendingZapIndex = (base + 1) % routes.size
        pendingZapTask?.let(handler::removeCallbacks)
        val task = Runnable {
            val target = pendingZapIndex
            pendingZapTask = null
            pendingZapIndex = -1
            if (target in routes.indices) selectPlaybackRoute(target, "遥控器连按停顿后切换")
        }
        pendingZapTask = task
        handler.postDelayed(task, 120L)
    }

    private fun switchToNextRoute(generation: Long, reason: String) {
        if (generation != sessionGeneration || activeSessionId == null) return
        cancelFirstFrameTimeout()
        cancelPrimaryRecovery()
        val isVodSession = sessionVodEpisodeIdentityKey != null
        val currentRoute = routeMetadata.getOrNull(routeIndex)
        val nextIndex = if (isVodSession) {
            currentRoute?.identityKey?.let(attemptedAutomaticRouteKeys::add)
            routeMetadata.indices.firstOrNull { candidateIndex ->
                candidateIndex != routeIndex &&
                    VodSourceMatchPolicy.canAutomaticallyFailover(
                        matchLevel = routeMetadata[candidateIndex].vodMatchLevel,
                        routeEpisodeIdentityKey = routeMetadata[candidateIndex].episodeIdentityKey,
                        expectedEpisodeIdentityKey = sessionVodEpisodeIdentityKey,
                        currentGeneration = sessionGeneration,
                        expectedGeneration = generation,
                        hardFailure = true,
                        automaticAttempts = automaticFailoverCount,
                        routeAlreadyAttempted = routeMetadata[candidateIndex].identityKey in attemptedAutomaticRouteKeys
                    )
            }
        } else (routeIndex + 1).takeIf { it in routes.indices }

        if (nextIndex == null) {
            updatePlaybackState(PlaybackUiState.FAILED)
            updateStatus("$reason；没有符合内容身份验证要求的备用线路，或本会话自动切线次数已达上限")
            activeRouteIdentity = null
            releasePlayerOnly()
            activeSessionId = null
            restoreLiveHome()
            return
        }

        if (isVodSession) {
            if (firstFrameRendered) {
                pendingFailoverPositionMs = player?.currentPosition?.takeIf { it > 0L } ?: 0L
                pendingFailoverDurationMs = player?.duration?.takeIf { it > 0L } ?: 0L
            } else {
                pendingFailoverPositionMs = 0L
                pendingFailoverDurationMs = 0L
            }
            pendingAutomaticFailoverHint = true
            automaticFailoverCount += 1
            routeMetadata[nextIndex].identityKey.let(attemptedAutomaticRouteKeys::add)
        }
        // Keep the user's persistent manual pin. A hard-fault fallback is session-local;
        // it must not silently rewrite the preference that the user explicitly locked.
        manualRouteSelectedForSession = false
        primaryRecoveryGate.markAutomaticFailover(System.currentTimeMillis())
        routeIndex = nextIndex
        diagnostics.log(activeSessionId!!, "ROUTE_SWITCH",
            "$reason -> ${routeIndex + 1}; automaticAttempts=$automaticFailoverCount; verified=${routeMetadata.getOrNull(routeIndex)?.vodMatchLevel}")
        val nextRole = if (routeMetadata.getOrNull(routeIndex)?.identityKey == primaryRouteIdentityKey) "主源" else "备用源"
        updateStatus("$reason；切换到${nextRole}线路 ${routeIndex + 1}")
        startRoute(generation)
    }

    private fun stopPlayback(message: String) {
        activeSessionId?.let { diagnostics.log(it, "SESSION_STOP", message) }
        stopProgressRecorder()
        invalidateSession()
        releasePlayerOnly()
        activeSessionId = null
        routes = emptyList()
        routeList.adapter = null
        updateStatus(message)
        restoreLiveHome()
    }

    private fun restoreLiveHome() {
        controlsHideTask?.let(handler::removeCallbacks)
        controlsHideTask = null
        playbackControls?.visibility = View.GONE
        shellHeader?.visibility = View.VISIBLE
        shellDock?.visibility = View.VISIBLE
        shellDock?.alpha = 1f

        rootContent?.setPadding(0, 0, 0, 0)
        homeScreen?.setPadding(0, 0, 0, 0)
        homeScreen?.let { screen ->
            for (index in 0 until screen.childCount) {
                val child = screen.getChildAt(index)
                child.visibility = if (child === videoContainer || child === liveBrowserPanel) View.GONE else View.VISIBLE
            }
        }
        videoContainer.layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f)
        window.decorView.systemUiVisibility = 0

        // A restrained 200 ms opacity settle softens the return from full-screen video
        // without introducing a black overlay or changing the sea-breeze mist-white palette.
        listOfNotNull(homeScreen, shellHeader, shellDock).forEach { surface ->
            surface.animate().cancel()
            surface.alpha = 0.965f
            surface.animate().alpha(1f).setDuration(200L).start()
        }
        if (::groupList.isInitialized) groupList.requestFocus()
    }

    private fun invalidateSession() {
        cancelPrimaryRecovery()
        primaryRecoveryGate.reset()
        activeRouteIdentity = null
        sessionVodEpisodeIdentityKey = null
        pendingFailoverPositionMs = 0L
        pendingFailoverDurationMs = 0L
        pendingAutomaticFailoverHint = false
        pendingChannelZapTask?.let(handler::removeCallbacks)
        pendingChannelZapTask = null
        pendingChannelZapEntry = null
        pendingZapTask?.let(handler::removeCallbacks)
        pendingZapTask = null
        pendingZapIndex = -1
        sessionGeneration += 1
        activeSessionId = null
        cancelFirstFrameTimeout()
    }

    private fun releasePlayerOnly() {
        cancelFirstFrameTimeout()
        cancelPrimaryRecovery()
        stopMpvFallback()
        val exo = player
        player = null
        if (exo != null) {
            runCatching { exo.clearVideoSurface() }
            runCatching { exo.release() }
        }
        if (::videoContainer.isInitialized) videoContainer.removeAllViews()
        textureView = null
        subtitleView = null
    }

    private fun attachVideoOutput(exo: ExoPlayer?) {
        videoContainer.removeAllViews()
        if (useTextureView) {
            textureView = TextureView(this).apply { isFocusable = false }
            videoContainer.addView(textureView, FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT))
            if (exo != null) exo.setVideoTextureView(textureView)
        } else {
            textureView = null
            surface = SurfaceView(this).apply {
                setBackgroundColor(Color.TRANSPARENT)
                isFocusable = false
                setZOrderOnTop(false)
                setZOrderMediaOverlay(false)
            }
            videoContainer.addView(surface, FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT))
            if (exo != null) exo.setVideoSurfaceView(surface)
        }
        attachPlaybackOverlays()
    }

    private fun attachPlaybackOverlays() {
            playbackStateLabel = TextView(this).apply {
                text = PlaybackUiState.CONNECTING.label
                textSize = 13f
                setTextColor(Color.WHITE)
                setPadding(dp(12), dp(7), dp(12), dp(7))
                background = GradientDrawable().apply {
                    cornerRadius = dp(12).toFloat()
                    setColor(Color.argb(176, 18, 31, 39))
                    setStroke(dp(1), Color.argb(150, 224, 195, 145))
                }
                isFocusable = false
            }
            videoContainer.addView(playbackStateLabel, FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.WRAP_CONTENT, FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.TOP or Gravity.START
            ).apply { topMargin = dp(22); leftMargin = dp(24) })

            subtitleView = SubtitleView(this).apply {
                setFractionalTextSize(subtitleTextSize)
                setApplyEmbeddedStyles(true)
                setApplyEmbeddedFontSizes(false)
                isFocusable = false
                isClickable = false
            }
            videoContainer.addView(subtitleView, FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT))
    
            val controls = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                gravity = Gravity.CENTER_HORIZONTAL
                setPadding(dp(8), dp(5), dp(8), dp(5))
                background = GradientDrawable(
                    GradientDrawable.Orientation.TOP_BOTTOM,
                    intArrayOf(Color.argb(198, 5, 17, 39), Color.argb(168, 10, 31, 58))
                ).apply {
                    cornerRadius = dp(12).toFloat()
                    setStroke(dp(1), Color.argb(175, 75, 160, 220))
                }
                elevation = dp(12).toFloat()
            }
            val actionRow = LinearLayout(this).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER
            }
            controls.addView(actionRow)

            fun control(title: String, action: () -> Unit): Button {
                val button = Button(this).apply {
                    text = title
                    isAllCaps = false
                    textSize = 11f
                    minHeight = dp(38)
                    setPadding(dp(9), 0, dp(9), 0)
                    setTextColor(Color.WHITE)
                    setOnClickListener {
                        resetPlaybackControlsTimer()
                        action()
                    }
                    setOnTouchListener { _, event ->
                        if (event.action == android.view.MotionEvent.ACTION_DOWN) resetPlaybackControlsTimer()
                        false
                    }
                }
                actionRow.addView(button, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(42)).apply {
                    marginStart = dp(3); marginEnd = dp(3)
                })
                return button
            }
            routeStatusControl = null
            if (livePlaybackSession) {
                control("选台") { showLiveDrawer() }
                routeStatusControl = control("线路1 · 极速") { showRoutePicker() }
            } else {
                routeStatusControl = control("线路") { showRoutePicker() }
                if (currentEpisodeIndex > 0) {
                    control("设片头结束点") { setCurrentIntroMarker() }
                    control("设片尾开始点") { setCurrentOutroMarker() }
                } else {
                    control("返回") { stopPlayback("已退出当前播放") }
                }
            }
            control("渲染：" + if (useTextureView) "Texture" else "Surface") {
                useTextureView = !useTextureView
                getSharedPreferences("vela_settings", MODE_PRIVATE).edit()
                    .putBoolean("texture_view", useTextureView).apply()
                startRoute(sessionGeneration)
            }
            control("解码：" + if (usingMpvFallback) "MPV软解" else "硬解") {
                if (usingMpvFallback) {
                    stopMpvFallback()
                    startRoute(sessionGeneration)
                } else {
                    startMpvFallback(sessionGeneration, "用户手动切换到 MPV 软解")
                }
            }
            control("字幕 / 音轨") { showTrackPicker() }
            control(if (danmakuEnabled) "弹幕开" else "弹幕关") { toggleDanmaku() }
            playbackControls = controls
            controls.setOnTouchListener { _, event ->
                if (event.action == android.view.MotionEvent.ACTION_DOWN) resetPlaybackControlsTimer()
                false
            }
            val revealPlaybackOverlay = View.OnClickListener {
                if (activeSessionId != null) {
                    if (livePlaybackSession) showLiveDrawer() else showPlaybackControls()
                }
            }
            videoContainer.isClickable = true
            videoContainer.setOnClickListener(revealPlaybackOverlay)
            surface.setOnClickListener(revealPlaybackOverlay)
            textureView?.setOnClickListener(revealPlaybackOverlay)
            controls.visibility = View.GONE
            videoContainer.addView(controls, FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.WRAP_CONTENT, FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL
            ).apply { bottomMargin = dp(14) })
            styleRemoteControls(controls)
        }
    
        private fun startProgressRecorder() {
            stopProgressRecorder()
            val capturedGeneration = sessionGeneration
            val capturedSessionId = activeSessionId ?: return
            val task = object : Runnable {
                override fun run() {
                    if (!EpisodeSkipPolicy.sessionMatches(capturedGeneration, capturedSessionId, sessionGeneration, activeSessionId)) return
                    val exo = player
                    if (exo != null && exo.isPlaying) {
                        val raw = routes.getOrNull(routeIndex).orEmpty()
                        val title = currentPlaybackTitle.ifBlank { raw.substringBefore('?').substringAfterLast('/').substringBeforeLast('.').ifBlank { "直播线路" } }
                        if (System.currentTimeMillis() - lastHistorySavedAtMs >= 10_000L) {
                            watchHistory.save(title, currentPlaybackYear, currentEpisodeIndex, exo.currentPosition,
                                exo.duration.takeIf { it > 0 }, currentSourceId, currentVodId)
                            refreshHomeShelves()
                            lastHistorySavedAtMs = System.currentTimeMillis()
                        }
                        if (currentEpisodeIndex > 0 && !outroAdvanceTriggered) {
                            val marker = episodeSkipStore.get(currentPlaybackTitle, currentPlaybackYear)
                            val remaining = marker.outroRemainingFor(exo.duration)
                            if (EpisodeSkipPolicy.shouldAdvance(exo.currentPosition, exo.duration, remaining, livePlaybackSession)) {
                                advanceToNextEpisode(capturedGeneration, capturedSessionId)
                            }
                        }
                        diagnostics.log(capturedSessionId, "PROGRESS_SAVED", title, exo.currentPosition)
                    }
                    if (EpisodeSkipPolicy.sessionMatches(capturedGeneration, capturedSessionId, sessionGeneration, activeSessionId)) {
                        handler.postDelayed(this, 1000L)
                    }
                }
            }
            progressTask = task
            lastHistorySavedAtMs = 0L
            handler.postDelayed(task, 1000L)
        }

        private fun showStoredDanmakuForCurrentEpisode() {
        if (currentEpisodeIndex <= 0) return
        danmakuStore.recent(currentPlaybackTitle, currentPlaybackYear, 10).forEachIndexed { index, message ->
            handler.postDelayed({ showDanmaku(message) }, index * 900L)
        }
    }

    private fun showDanmaku(message: String) {
            if (!danmakuEnabled || !::videoContainer.isInitialized || videoContainer.width <= 0) return
            val safe = message.trim().take(140)
            if (safe.isEmpty()) return
            while (danmakuViews.size >= 12) {
                val oldest = danmakuViews.firstOrNull() ?: break
                danmakuViews.remove(oldest)
                videoContainer.removeView(oldest)
            }
            val view = TextView(this).apply {
                text = safe
                textSize = 19f
                setTextColor(Color.WHITE)
                alpha = danmakuAlpha
                setShadowLayer(dp(3).toFloat(), 1f, 2f, Color.BLACK)
                isFocusable = false
                isClickable = false
            }
            danmakuViews += view
            val lane = (danmakuViews.size - 1) % 3
            val regionTop = (videoContainer.height * danmakuRegion / 3).coerceAtLeast(0)
            val params = FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT,
                Gravity.TOP or Gravity.END
            ).apply { topMargin = regionTop + dp(18 + lane * 34); marginEnd = -dp(8) }
            videoContainer.addView(view, params)
            view.post {
                val animator = android.animation.ValueAnimator.ofFloat(videoContainer.width.toFloat(), -view.width.toFloat() - dp(24))
                animator.duration = (8500L + (safe.length * 35L)).coerceIn(8500L, 14000L)
                animator.interpolator = android.view.animation.LinearInterpolator()
                animator.addUpdateListener { view.translationX = it.animatedValue as Float }
                animator.addListener(object : android.animation.AnimatorListenerAdapter() {
                    override fun onAnimationEnd(animation: android.animation.Animator) {
                        danmakuViews.remove(view)
                        videoContainer.removeView(view)
                    }
                })
                animator.start()
            }
        }
    
        private fun setDanmakuAlpha(value: Float) {
        danmakuAlpha = value.coerceIn(0.2f, 1f)
        danmakuViews.forEach { it.alpha = danmakuAlpha }
        Toast.makeText(this, "弹幕透明度：${(danmakuAlpha * 100).toInt()}%", Toast.LENGTH_SHORT).show()
    }

    private fun cycleDanmakuRegion() {
        danmakuRegion = (danmakuRegion + 1) % 3
        danmakuViews.forEachIndexed { index, view ->
            val params = view.layoutParams as? FrameLayout.LayoutParams ?: return@forEachIndexed
            params.topMargin = (videoContainer.height * danmakuRegion / 3) + dp(18 + (index % 3) * 34)
            view.layoutParams = params
        }
        Toast.makeText(this, arrayOf("顶部 1/3", "中部 1/3", "底部 1/3")[danmakuRegion], Toast.LENGTH_SHORT).show()
    }

    private fun toggleDanmaku() {
            danmakuEnabled = !danmakuEnabled
            if (!danmakuEnabled) {
                danmakuViews.toList().forEach(videoContainer::removeView)
                danmakuViews.clear()
            }
            Toast.makeText(this, if (danmakuEnabled) "弹幕已开启" else "弹幕已关闭", Toast.LENGTH_SHORT).show()
        }
    
        private var introAutoSkipSuppressed = false
        private var pendingAutoIntroSeekTargetMs: Long? = null
        private var introSkipHint: Button? = null

        private fun showIntroSkippedHint(exo: ExoPlayer, generation: Long, sessionId: String) {
            introSkipHint?.let(videoContainer::removeView)
            val hint = Button(this).apply {
                text = "已跳过片头 · 回看"
                isFocusable = true
                isFocusableInTouchMode = true
                setOnClickListener {
                    if (EpisodeSkipPolicy.sessionMatches(generation, sessionId, sessionGeneration, activeSessionId)) {
                        introAutoSkipSuppressed = true
                        exo.seekTo(0L)
                        videoContainer.removeView(this)
                        introSkipHint = null
                        videoContainer.requestFocus()
                    }
                }
            }
            introSkipHint = hint
            videoContainer.addView(hint, FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.WRAP_CONTENT, dp(44), Gravity.BOTTOM or Gravity.END
            ).apply { rightMargin = dp(22); bottomMargin = dp(72) })
            hint.requestFocus()
            handler.postDelayed({
                if (introSkipHint === hint) {
                    videoContainer.removeView(hint)
                    introSkipHint = null
                    videoContainer.requestFocus()
                }
            }, 5_000L)
        }

        private fun maybeSkipIntro(exo: ExoPlayer) {
            if (currentEpisodeIndex <= 0 || currentPlaybackTitle.isBlank() || introAutoSkipSuppressed) return
            val marker = episodeSkipStore.get(currentPlaybackTitle, currentPlaybackYear)
            if (EpisodeSkipPolicy.shouldSkipIntro(exo.currentPosition, marker.introEndMs, introAutoSkipSuppressed)) {
                val sessionId = activeSessionId ?: return
                val generation = sessionGeneration
                pendingAutoIntroSeekTargetMs = marker.introEndMs
                exo.seekTo(marker.introEndMs)
                showIntroSkippedHint(exo, generation, sessionId)
                diagnostics.log(sessionId, "INTRO_SKIPPED", "to=${marker.introEndMs}")
            }
        }

        private fun advanceToNextEpisode(expectedGeneration: Long, expectedSessionId: String) {
            if (!EpisodeSkipPolicy.sessionMatches(expectedGeneration, expectedSessionId, sessionGeneration, activeSessionId)) return
            val nextIndex = currentEpisodeIndex
            val nextUrl = currentEpisodeUrls.getOrNull(nextIndex)
            if (!EpisodeSkipPolicy.canAdvance(outroAdvanceTriggered, !nextUrl.isNullOrBlank())) return
            outroAdvanceTriggered = true
            currentEpisodeIndex = nextIndex + 1
            routeInput.setText(nextUrl!!)
            diagnostics.log(expectedSessionId, "AUTO_NEXT_EPISODE", "episode=${currentEpisodeIndex}")
            beginPlayback("$currentPlaybackTitle · 第 ${currentEpisodeIndex} 集")
        }

        private fun setCurrentIntroMarker() {
            if (currentEpisodeIndex <= 0 || currentPlaybackTitle.isBlank()) {
                Toast.makeText(this, "请先播放电视剧或动漫剧集", Toast.LENGTH_SHORT).show()
                return
            }
            val position = if (usingMpvFallback) mpvFallbackView?.currentPositionMs() ?: 0L else player?.currentPosition ?: 0L
        val marker = episodeSkipStore.setIntroEnd(currentPlaybackTitle, currentPlaybackYear, position)
            Toast.makeText(this, "已记忆片头结束点：${marker.introEndMs / 1000} 秒", Toast.LENGTH_SHORT).show()
        }
    
        private fun setCurrentOutroMarker() {
            if (currentEpisodeIndex <= 0 || currentPlaybackTitle.isBlank() || livePlaybackSession) {
                Toast.makeText(this, "片尾记忆仅支持有确定时长的点播剧集", Toast.LENGTH_SHORT).show()
                return
            }
            val exo = player
            val duration = exo?.duration ?: 0L
            val position = if (usingMpvFallback) mpvFallbackView?.currentPositionMs() ?: 0L else exo?.currentPosition ?: 0L
            val remaining = EpisodeSkipPolicy.remainingAt(position, duration, livePlaybackSession)
            if (remaining == null) {
                Toast.makeText(this, "当前资源时长未知，无法记忆片尾", Toast.LENGTH_SHORT).show()
                return
            }
            val marker = episodeSkipStore.setOutroRemaining(currentPlaybackTitle, currentPlaybackYear, remaining) ?: return
            Toast.makeText(this, "已记忆片尾剩余：${marker.outroRemainingMs / 1000} 秒", Toast.LENGTH_SHORT).show()
        }

        private fun stopProgressRecorder() {
            progressTask?.let(handler::removeCallbacks)
            progressTask = null
        }
    
        private fun showDiagnostics() {
            AlertDialog.Builder(this).setTitle("播放诊断日志")
                .setMessage(diagnostics.dump())
                .setPositiveButton("关闭", null)
                .setNeutralButton("复制") { _, _ ->
                    val clipboard = getSystemService(CLIPBOARD_SERVICE) as android.content.ClipboardManager
                    clipboard.setPrimaryClip(android.content.ClipData.newPlainText("VELA diagnostics", diagnostics.dump()))
                    Toast.makeText(this, "诊断日志已复制", Toast.LENGTH_SHORT).show()
                }.show()
        }
    
        private fun showMoreHub() {
            val entries = arrayOf("短剧", "YouTube", "KTV", "源管理 / 设置")
            AlertDialog.Builder(this)
                .setTitle("更多 / 扩展")
                .setItems(entries) { _, which ->
                    when (which) {
                        0 -> showCmsSourcePicker("短剧")
                        1 -> showYouTubeHub()
                        2 -> Toast.makeText(this, "KTV 曲库与点歌模块正在独立接入", Toast.LENGTH_LONG).show()
                        3 -> showSourceManager()
                    }
                }
                .setNegativeButton("关闭", null)
                .show()
                .also { styleDialog(it) }
        }

        private fun showSourceManager() {
            val entries = sourceManager.all()
            val content = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(16), dp(8), dp(16), dp(8)) }
            content.addView(Button(this).apply {
                text = "＋ 自定义点播源（输入 CMS JSON API）"
                isFocusable = true
                setOnClickListener { showAddSourceDialog("CMS_JSON") }
            }, LinearLayout.LayoutParams.MATCH_PARENT, dp(50))
            content.addView(Button(this).apply {
                text = "📱 扫码新增源"; isFocusable = true
                setOnClickListener { startQrSourceTransfer() }
            }, LinearLayout.LayoutParams.MATCH_PARENT, dp(50))
            if (entries.isEmpty()) content.addView(label("暂无已添加订阅源。可扫码新增，或手动添加。", 14, Color.rgb(105, 132, 137)))
            entries.forEach { source ->
                val row = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(10), dp(10), dp(10), dp(10)); setBackgroundColor(Color.rgb(245, 249, 248)) }
                val count = source.config.optInt("lastChannelCount", -1)
                val statusText = source.config.optString("lastRefreshStatus", "尚未拉取")
                row.addView(label("${if (source.enabled) "●" else "○"} ${source.name}  ·  ${source.kind}", 15, Color.rgb(36, 62, 68)))
                row.addView(label(source.config.optString("url"), 11, Color.rgb(105, 132, 137)).apply { setPadding(0, dp(4), 0, dp(4)) })
                val countLabel = when (source.kind) {
                    "WEBDAV" -> "个文件/文件夹"
                    "VOD_MANIFEST" -> "个已验证可播接口"
                    else -> "个频道"
                }
                row.addView(label("状态：$statusText  ·  ${if (count >= 0) "$count $countLabel" else "尚未读取"}", 12, if (statusText == "成功") Color.rgb(42, 132, 111) else Color.rgb(105, 132, 137)))
                source.config.optString("lastRefreshError").takeIf { it.isNotBlank() }?.let { row.addView(label("错误：$it", 11, Color.rgb(255, 170, 130))) }
                val actions = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
                fun actionButton(title: String, click: () -> Unit) {
                    actions.addView(Button(this@MainActivity).apply { text = title; isFocusable = true; setOnClickListener { click() } },
                        LinearLayout.LayoutParams(0, dp(42), 1f).apply { marginEnd = dp(4) })
                }
                actionButton(if (source.kind == "WEBDAV") "浏览网盘" else if (source.kind == "VOD_MANIFEST") "浏览影视目录" else "立即加载 / 切换") {
                    if (source.kind == "WEBDAV") browseWebDav(source, source.config.optString("url"))
                    else if (source.kind == "M3U") loadLiveSource(source, onlyThisSource = source.id == "vela-default-velatv-sports")
                    else if (source.kind == "VOD_MANIFEST") showVodManifest(source, "影视点播")
                    else showCmsBrowser(source)
                }
                actionButton(if (source.kind == "WEBDAV") "刷新目录" else "刷新") {
                    if (source.kind == "WEBDAV") browseWebDav(source, source.config.optString("url"))
                    else refreshSource(source)
                }
                if (source.kind == "WEBDAV") {
                    actionButton("清除授权") {
                        AlertDialog.Builder(this).setTitle("清除 NAS 授权")
                            .setMessage("将清除该 NAS 地址已保存的凭据及当前会话授权；下次浏览时需要重新输入。")
                            .setPositiveButton("清除") { _, _ ->
                                sourceManager.clearWebDavAuthorization(source.id)
                                Toast.makeText(this, "已清除该 NAS 授权", Toast.LENGTH_SHORT).show()
                                sourceManagerDialog?.dismiss()
                                showSourceManager()
                            }.setNegativeButton("取消", null).show()
                    }
                }
                actionButton("删除") {
                    AlertDialog.Builder(this).setTitle("删除订阅源").setMessage("确定删除「${source.name}」？")
                        .setPositiveButton("删除") { _, _ -> sourceManager.hardDelete(source.id); sourceManagerDialog?.dismiss(); showSourceManager() }
                        .setNegativeButton("取消", null).show()
                }
                if (source.kind != "WEBDAV") {
                    actionButton("覆盖地址") {
                        val input = EditText(this).apply {
                            hint = "HTTP / HTTPS 源地址"
                            setSingleLine(true)
                            setText(source.config.optString("url"))
                        }
                        AlertDialog.Builder(this).setTitle("覆盖「${source.name}」地址").setView(input)
                            .setPositiveButton("保存") { _, _ ->
                                runCatching { sourceManager.updateUrl(source.id, input.text.toString()) }
                                    .onSuccess { updated ->
                                        sourceManagerDialog?.dismiss()
                                        if (updated.kind == "M3U") {
                                            loadLiveSource(updated, onlyThisSource = updated.id == "vela-default-velatv-sports")
                                        } else {
                                            refreshSource(updated)
                                        }
                                    }
                                    .onFailure { Toast.makeText(this, "地址覆盖失败：${it.message}", Toast.LENGTH_LONG).show() }
                            }
                            .setNegativeButton("取消", null).show().also { styleDialog(it) }
                    }
                }
                row.addView(actions)
                content.addView(row, LinearLayout.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
                content.addView(View(this), LinearLayout.LayoutParams(1, dp(8)))
            }
            content.addView(Button(this).apply { text = "＋ 添加直播源 / WebDAV 网盘"; isFocusable = true; setOnClickListener { chooseSourceKind() } },
                LinearLayout.LayoutParams.MATCH_PARENT, dp(48))
            val scroll = android.widget.ScrollView(this).apply { addView(content) }
            sourceManagerDialog = AlertDialog.Builder(this).setTitle("订阅源管理 · ${entries.size} 个")
                .setView(scroll).setNegativeButton("关闭", null).create().also { styleDialog(it); it.show() }
        }
    
        private fun loadLiveSource(source: VelaSource, onlyThisSource: Boolean = false) {
            if (!source.enabled) { Toast.makeText(this, "该源已停用，请先启用", Toast.LENGTH_SHORT).show(); return }
            sourceManagerDialog?.dismiss()
            updateStatus("优先加载 VELATV 默认源，并继续汇总其他启用源…")
            io.execute {
                val enabledSources = (if (onlyThisSource) listOf(source) else sourceManager.all().filter { it.enabled && it.kind == "M3U" })
                    .filter { it.enabled && it.kind == "M3U" }
                    .sortedBy { if (it.id == "vela-default-velatv-live") 0 else 1 }
                val loaded = mutableListOf<LiveChannelEntry>()
                val failures = mutableListOf<String>()
                enabledSources.forEach { enabled ->
                    val beforeCount = loaded.size
                    runCatching {
                        val sourceUrl = enabled.config.getString("url")
                        val channels = if (isDirectMediaUrl(sourceUrl)) {
                            listOf(ParsedChannel(enabled.name, enabled.name, listOf(ParsedRoute(sourceUrl, sourceId = enabled.id))))
                        } else {
                            val playlistText = SourceHttp.get(sourceUrl, sourceId = enabled.id)
                            Regex("""# JIEGEX-UPDATED:\s*(.+)""").find(playlistText)?.groupValues?.getOrNull(1)?.trim()?.let { stamp ->
                                handler.post { sourceUpdatedLabel.text = "最新更新：$stamp" }
                            }
                            LiveSourceParser.parse(playlistText, enabled.id).map { channel ->
                                channel.copy(group = channel.group.removePrefix("${enabled.name} · ").trim())
                            }.also { if (it.isEmpty()) error("未识别到频道") }
                        }
                        loaded += channels.map { LiveChannelEntry(enabled.id, it) }
                        sourceManager.updateRefreshResult(enabled.id, "成功", channels.size)
                    }.onFailure { error ->
                        val reason = error.message ?: error.javaClass.simpleName
                        sourceManager.updateRefreshResult(enabled.id, "失败", error = reason)
                        failures += "${enabled.name}：$reason"
                    }
                    if (loaded.size > beforeCount) {
                        renderLiveChannels(loaded.toList(), enabledSources.size, failures.toList(), final = false)
                    }
                }
                renderLiveChannels(loaded.toList(), enabledSources.size, failures.toList(), final = true)
            }
        }

        private fun rankLiveRoutes(channel: ParsedChannel, sourceId: String?): ParsedChannel {
            if (channel.routes.size < 2) return channel
            val ranked = channel.routes.map { route ->
                val routeSourceId = route.sourceId ?: sourceId
                if (!NetworkCompat.isUrlAllowed(route.url, routeSourceId)) return@map route.copy(latencyMs = null)
                val started = System.nanoTime()
                val latency = runCatching {
                    val client = NetworkCompat.httpClient(routeSourceId).newBuilder()
                        .connectTimeout(1400, java.util.concurrent.TimeUnit.MILLISECONDS)
                        .readTimeout(1400, java.util.concurrent.TimeUnit.MILLISECONDS)
                        .callTimeout(1400, java.util.concurrent.TimeUnit.MILLISECONDS)
                        .build()
                    val request = okhttp3.Request.Builder().url(route.url)
                        .header("Range", "bytes=0-0")
                        .apply {
                            route.userAgent?.takeIf { it.isNotBlank() }?.let { header("User-Agent", it) }
                            route.referer?.takeIf { it.isNotBlank() }?.let { header("Referer", it) }
                            route.authorization?.takeIf { it.isNotBlank() }?.let { header("Authorization", it) }
                        }.build()
                    client.newCall(request).execute().use { response ->
                        if (response.code !in 200..206) error("HTTP ${response.code}")
                        runCatching { response.body?.byteStream()?.use { it.read() } }
                    }
                    (System.nanoTime() - started) / 1_000_000L
                }.getOrNull()
                route.copy(latencyMs = latency)
            }
            val measured = ranked.filter { it.latencyMs != null }
            val ordered = if (measured.isNotEmpty()) ranked.sortedBy { it.latencyMs ?: Long.MAX_VALUE } else channel.routes
            return channel.copy(routes = ordered)
        }

        private fun renderLiveChannels(
            entries: List<LiveChannelEntry>,
            enabledSourceCount: Int,
            failures: List<String>,
            final: Boolean
        ) {
            val merged = linkedMapOf<String, LiveChannelEntry>()
            val probePool = java.util.concurrent.Executors.newFixedThreadPool(8)
            try {
            val rankedEntries = entries.map { rawEntry ->
                probePool.submit<LiveChannelEntry> { rawEntry.copy(channel = rankLiveRoutes(rawEntry.channel, rawEntry.sourceId)) }
            }
            rankedEntries.forEach { future ->
                val entry = runCatching { future.get(3, java.util.concurrent.TimeUnit.SECONDS) }.getOrElse { entries[rankedEntries.indexOf(future)] }
                val key = normalizeChannelMatchKey(entry.channel.name)
                val previous = merged[key]
                if (previous == null) merged[key] = entry
                else {
                    val combinedRoutes = (previous.channel.routes + entry.channel.routes).distinctBy { it.identityKey }.sortedBy { it.latencyMs ?: Long.MAX_VALUE }
                    merged[key] = previous.copy(channel = previous.channel.copy(routes = combinedRoutes))
                }
            }
            } finally {
                probePool.shutdownNow()
            }
            val aggregated = merged.values.toList()
            runOnUiThread {
                val previousGroups = loadedLiveChannels.map { it.channel.group }.distinct()
                val previousGroup = previousGroups.getOrNull(groupList.selectedItemPosition)
                val previousChannelName = channelList.selectedItem?.toString()?.substringBefore("  ·")
                loadedLiveChannels = aggregated
                refreshHomeShelves()
                val groupOrder = listOf("📺 央视频道", "📡 卫视频道", "🌏 国际频道", "🏅 体育频道", "⚽ 赛事直播")
                val groups = groupOrder
                groupList.adapter = remoteListAdapter(groups.map { group ->
                    "$group  ·  ${aggregated.count { it.channel.group == group }}"
                })
                fun showGroup(position: Int) {
                    val rows = aggregated.filter { it.channel.group == groups.getOrNull(position) }
                    channelList.adapter = remoteListAdapter(rows.map { it.channel.name })
                    val selectedChannel = rows.indexOfFirst { it.channel.name == previousChannelName }
                    channelList.setSelection(selectedChannel.coerceAtLeast(0))
                    channelList.setOnItemClickListener { _, _, index, _ ->
                        rows.getOrNull(index)?.let { queueLiveChannelZap(it) }
                    }
                }
                groupList.setOnItemClickListener { _, _, position, _ -> showGroup(position) }
                if (groups.isNotEmpty()) {
                    val targetGroup = groups.indexOf(previousGroup).takeIf { it >= 0 } ?: 0
                    groupList.setSelection(targetGroup)
                    showGroup(targetGroup)
                } else {
                    channelList.adapter = null
                }
                val count = aggregated.size
                val routeTotal = aggregated.sumOf { it.channel.routes.size }
                val summary = if (final) {
                    "已汇总 $enabledSourceCount 个启用源：${groups.size} 个分组 / $count 个频道 / $routeTotal 条线路"
                } else {
                    "已先显示 $count 个频道 / $routeTotal 条线路，正在继续汇总其他订阅源…"
                }
                updateStatus(if (failures.isEmpty()) summary else "$summary；失败 ${failures.size} 个源")
                if (final) {
                    val refreshedAt = java.text.SimpleDateFormat("yyyy-MM-dd HH:mm", java.util.Locale.getDefault()).format(java.util.Date())
                    sourceUpdatedLabel.text = "最新更新：$refreshedAt"
                    getSharedPreferences("vela_settings", MODE_PRIVATE).edit().putString("live_last_refresh", refreshedAt).apply()
                    Toast.makeText(this, summary, Toast.LENGTH_LONG).show()
                    if (failures.isNotEmpty()) Toast.makeText(this, failures.joinToString("\n"), Toast.LENGTH_LONG).show()
                    if (!initialLiveAutostartDone && activeSessionId == null && aggregated.isNotEmpty()) {
                        initialLiveAutostartDone = true
                        val lastSuccessful = getSharedPreferences("vela_recent_live_channels", MODE_PRIVATE)
                            .getString("last_successful_channel", null)
                        val target = aggregated.firstOrNull { it.channel.name == lastSuccessful && it.channel.routes.isNotEmpty() }
                            ?: aggregated.firstOrNull { normalizeChannelMatchKey(it.channel.name).startsWith(normalizeChannelMatchKey("CCTV-1")) && it.channel.routes.isNotEmpty() }
                            ?: aggregated.firstOrNull { it.channel.routes.isNotEmpty() }
                        target?.let { entry ->
                            autoStartFallbackQueue.clear()
                            autoStartFallbackQueue.addAll(aggregated.filter {
                                normalizeChannelMatchKey(it.channel.name) != normalizeChannelMatchKey(entry.channel.name) && it.channel.routes.isNotEmpty()
                            }.sortedByDescending { it.channel.routes.any { route -> route.latencyMs != null } })
                            autoStartInProgress = true
                            handler.post { if (activeSessionId == null && !isFinishing) playLiveChannel(entry.channel, entry.sourceId, isAutoStartFallback = true) }
                        }
                    }
                }
            }
        }

        private fun normalizeChannelMatchKey(value: String): String =
            value.trim().lowercase()
                .replace(Regex("""[\\s_]+"""), "")
                .replace(Regex("""^(?:cctv)[\\s_-]*"""), "cctv")
                .replace(Regex("""[（(].*?[）)]"""), "")
                .replace(Regex("""[-—:：]"""), "")
    
        private fun isDirectMediaUrl(value: String): Boolean {
            val path = runCatching { java.net.URL(value).path.lowercase() }.getOrDefault(value.substringBefore('?').lowercase())
            return listOf(".m3u8", ".mp4", ".flv", ".ts", ".m4v", ".mpd", ".mov", ".mkv").any { path.endsWith(it) }
    }

    private fun showLiveDrawer(preferredGroup: String? = null) {
        if (isFinishing) return
        if (loadedLiveChannels.isEmpty()) {
            Toast.makeText(this, "正在读取真实频道列表，请稍后重试", Toast.LENGTH_SHORT).show()
            return
        }
        liveDrawerDialog?.dismiss()
        hidePlaybackControls()
        val returnFocus = currentFocus ?: if (activeSessionId != null) videoContainer else shellDock
        val panel = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(10), dp(12), dp(10), dp(12))
            background = android.graphics.drawable.ColorDrawable(Color.TRANSPARENT)
        }
        panel.addView(label(if (preferredGroup == "⚽ 赛事直播") "体育赛事" else "电视直播", 18, Color.rgb(36, 62, 68)).apply {
            setPadding(dp(6), dp(4), 0, dp(10))
        })
        val columns = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        val groups = listOf("📺 央视频道", "📡 卫视频道", "🌏 国际频道", "🏅 体育频道", "⚽ 赛事直播")
        val groupsView = ListView(this).apply {
            divider = null
            isFocusable = true
            isFocusableInTouchMode = true
            setBackgroundColor(Color.argb(190, 239, 246, 245))
        }
        val channelsView = ListView(this).apply {
            divider = null
            isFocusable = true
            isFocusableInTouchMode = true
            setBackgroundColor(Color.argb(170, 248, 252, 251))
        }
        groupsView.id = View.generateViewId()
        channelsView.id = View.generateViewId()
        groupsView.nextFocusRightId = channelsView.id
        channelsView.nextFocusLeftId = groupsView.id
        columns.addView(groupsView, LinearLayout.LayoutParams(dp(124), LinearLayout.LayoutParams.MATCH_PARENT))
        columns.addView(channelsView, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.MATCH_PARENT, 1f))
        panel.addView(columns, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.MATCH_PARENT))
        groupsView.adapter = remoteListAdapter(groups)
        fun showGroup(position: Int) {
            val rows = loadedLiveChannels.filter { it.channel.group == groups.getOrNull(position) }
            channelsView.adapter = remoteListAdapter(rows.map { it.channel.name })
            channelsView.setSelection(0)
            channelsView.setOnItemClickListener { _, _, index, _ ->
                rows.getOrNull(index)?.let { entry ->
                    liveDrawerDialog?.dismiss()
                    queueLiveChannelZap(entry)
                }
            }
            channelsView.setOnItemSelectedListener(object : android.widget.AdapterView.OnItemSelectedListener {
                override fun onItemSelected(parent: android.widget.AdapterView<*>?, view: View?, position: Int, id: Long) {
                    resetDrawerHideTimer()
                }
                override fun onNothingSelected(parent: android.widget.AdapterView<*>?) {}
            })
            resetDrawerHideTimer()
        }
        panel.setOnTouchListener { _, event ->
            if (event.action == android.view.MotionEvent.ACTION_DOWN) resetDrawerHideTimer()
            false
        }
        groupsView.setOnTouchListener { _, event ->
            if (event.action == android.view.MotionEvent.ACTION_DOWN) resetDrawerHideTimer()
            false
        }
        channelsView.setOnTouchListener { _, event ->
            if (event.action == android.view.MotionEvent.ACTION_DOWN) resetDrawerHideTimer()
            false
        }
        groupsView.setOnItemClickListener { _, _, position, _ -> showGroup(position) }
        groupsView.setOnItemSelectedListener(object : android.widget.AdapterView.OnItemSelectedListener {
            override fun onItemSelected(parent: android.widget.AdapterView<*>?, view: View?, position: Int, id: Long) {
                showGroup(position)
            }
            override fun onNothingSelected(parent: android.widget.AdapterView<*>?) {}
        })
        val drawerFrame = LiveDrawerFrame(this).apply {
            clipChildren = false
            clipToPadding = false
            addView(panel, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        }
        val dialog = AlertDialog.Builder(this).setView(drawerFrame).create()
        liveDrawerDialog = dialog
        focusCoordinator.pushModal(drawerFrame, returnFocus)
        dialog.setOnDismissListener {
            drawerHideTask?.let(handler::removeCallbacks)
            drawerHideTask = null
            liveDrawerDialog = null
            val restored = focusCoordinator.popModal()
            if (restored != null) restored.requestFocus()
            else if (returnFocus != null) {
                if (returnFocus.parent === playbackControls && activeSessionId != null) {
                    playbackControls?.visibility = View.VISIBLE
                    returnFocus.requestFocus()
                    resetPlaybackControlsTimer()
                } else returnFocus.requestFocus()
            }
        }
        dialog.show()
        dialog.window?.apply {
            setBackgroundDrawableResource(android.R.color.transparent)
            setDimAmount(0f)
            setLayout(dp(642), dp(470))
            setGravity(Gravity.START or Gravity.BOTTOM)
            decorView.alpha = 1f
            decorView.setOnTouchListener { _, event ->
                if (event.action == android.view.MotionEvent.ACTION_DOWN) resetDrawerHideTimer()
                false
            }
        }
        val initialGroup = groups.indexOf(preferredGroup).takeIf { it >= 0 } ?: 0
        groupsView.setSelection(initialGroup)
        showGroup(initialGroup)
        groupsView.requestFocus()
        resetDrawerHideTimer()
        styleRemoteControls(dialog.window?.decorView)
    }

    private fun revealDock() {
        val dock = shellDock ?: return
        if (activeSessionId != null) return
        dock.animate().cancel()
        dock.visibility = View.VISIBLE
        dock.alpha = 1f

    }

    private fun resetDrawerHideTimer() {
        drawerHideTask?.let(handler::removeCallbacks)
        liveDrawerDialog?.window?.decorView?.let { decor ->
            decor.animate().cancel()
            decor.alpha = 1f
        }
        val task = Runnable { hideLiveDrawerAnimated() }
        drawerHideTask = task
        handler.postDelayed(task, 3_500L)
    }

    private fun hideLiveDrawerAnimated() {
        val dialog = liveDrawerDialog ?: return
        drawerHideTask?.let(handler::removeCallbacks)
        drawerHideTask = null
        val decor = dialog.window?.decorView
        if (decor == null) {
            dialog.dismiss()
            return
        }
        decor.animate().cancel()
        decor.animate()
            .alpha(0f)
            .setDuration(220L)
            .withEndAction { if (liveDrawerDialog === dialog) dialog.dismiss() }
            .start()
    }

    private fun recordSuccessfulLiveChannel(name: String) {
        if (name.isBlank()) return
        getSharedPreferences("vela_recent_live_channels", MODE_PRIVATE).edit().putString("last_successful_channel", name).apply()
    }

    private fun recordRecentLiveChannel(name: String) {
        val prefs = getSharedPreferences("vela_recent_live_channels", MODE_PRIVATE)
        val old = runCatching { org.json.JSONArray(prefs.getString("names", "[]")) }.getOrElse { org.json.JSONArray() }
        val names = (0 until old.length()).mapNotNull { old.optString(it).takeIf(String::isNotBlank) }.filterNot { it == name }.toMutableList()
        names.add(0, name)
        val next = org.json.JSONArray()
        names.take(8).forEach { next.put(it) }
        prefs.edit().putString("names", next.toString()).apply()
        refreshHomeShelves()
    }

    private fun refreshHomeShelves() {
        val continueRow = homeContinueRow ?: return
        continueRow.removeAllViews()
        val records = watchHistory.all().filter { !it.completed && !it.vodId.isNullOrBlank() && !it.sourceId.isNullOrBlank() }
            .sortedByDescending { it.updatedAtMs }.take(4)
        if (records.isEmpty()) continueRow.addView(label("暂无本机观看记录", 12, Color.rgb(133, 153, 158)))
        else records.forEach { record ->
            val button = Button(this).apply {
                text = record.title + if (record.episodeIndex > 0) " · 第" + record.episodeIndex + "集" else ""
                isAllCaps = false
                textSize = 12f
                setTextColor(Color.rgb(46, 70, 76))
                setOnClickListener { resumeWatchRecord(record) }
            }
            continueRow.addView(button, LinearLayout.LayoutParams(dp(210), dp(42)).apply { marginEnd = dp(8) })
            styleRemoteControls(button)
        }
        val recentRow = homeRecentChannelsRow ?: return
        recentRow.removeAllViews()
        val stored = runCatching { org.json.JSONArray(getSharedPreferences("vela_recent_live_channels", MODE_PRIVATE).getString("names", "[]")) }
            .getOrElse { org.json.JSONArray() }
        val names = (0 until stored.length()).mapNotNull { stored.optString(it).takeIf(String::isNotBlank) }
        if (names.isEmpty()) recentRow.addView(label("开始观看后，这里会显示最近常看频道", 12, Color.rgb(133, 153, 158)))
        else names.take(6).forEach { name ->
            val button = Button(this).apply {
                text = name
                isAllCaps = false
                textSize = 12f
                setTextColor(Color.rgb(46, 70, 76))
                setOnClickListener {
                    val entry = loadedLiveChannels.firstOrNull { it.channel.name == name }
                    if (entry != null) playLiveChannel(entry.channel, entry.sourceId)
                    else Toast.makeText(this@MainActivity, "频道正在刷新，请稍后再试", Toast.LENGTH_SHORT).show()
                }
            }
            recentRow.addView(button, LinearLayout.LayoutParams(dp(142), dp(42)).apply { marginEnd = dp(8) })
            styleRemoteControls(button)
        }
    }

    private fun resumeWatchRecord(record: WatchRecord) {
        val source = sourceManager.all().firstOrNull { it.id == record.sourceId && it.kind == "CMS_JSON" && it.enabled }
        val vodId = record.vodId ?: return
        if (source == null) {
            Toast.makeText(this, "原影视源已不可用，请在本机源管理中重新启用", Toast.LENGTH_LONG).show()
            return
        }
        Toast.makeText(this, "正在读取本机观看记录并恢复播放…", Toast.LENGTH_SHORT).show()
        io.execute {
            val result = runCatching {
                val baseUrl = source.config.getString("url")
                val lines = CmsApiClient.detail(baseUrl, vodId, source.id)
                val episodeGroups = CmsEpisodeRouteGrouper.group(lines).map { group ->
                    group.copy(routes = group.routes.map { (lineName, episodeUrl) ->
                        val resolved = runCatching { java.net.URL(java.net.URL(baseUrl), episodeUrl).toString() }.getOrDefault(episodeUrl)
                        lineName to resolved
                    })
                }
                check(episodeGroups.isNotEmpty()) { "未找到可播放集数" }
                val legacyEpisodeLabel = lines.flatMap { line -> line.episodes }.getOrNull(record.episodeIndex - 1)?.first
                val legacyMappedIndex = legacyEpisodeLabel?.let { label ->
                    episodeGroups.indexOfFirst { CmsEpisodeRouteGrouper.normalizeLabel(it.episodeName) == CmsEpisodeRouteGrouper.normalizeLabel(label) }
                } ?: -1
                val index = if (legacyMappedIndex >= 0) legacyMappedIndex else (record.episodeIndex - 1).coerceIn(0, episodeGroups.lastIndex)
                val routeInput = episodeGroups[index].routeInput
                val allUrls = episodeGroups.map { it.routeInput }
                Triple(index, routeInput, allUrls)
            }
            runOnUiThread {
                result.onSuccess { (index, url, allUrls) ->
                    currentPlaybackTitle = record.title
                    currentVodId = vodId
                    currentPlaybackYear = record.year
                    currentEpisodeIndex = index + 1
                    currentEpisodeUrls = allUrls
                    currentSourceId = source.id
                    routeMetadata = emptyList()
                    routeInput.setText(url)
                    userAgentInput.setText("")
                    refererInput.setText(source.config.optString("referer"))
                    livePlaybackSession = false
                    liveGuard.isChecked = false
                    pendingResumePositionMs = record.positionMs.coerceAtLeast(0)
                    beginPlayback(record.title + " · 继续观看")
                }.onFailure { Toast.makeText(this, "继续观看失败：" + it.message, Toast.LENGTH_LONG).show() }
            }
        }
    }

    private fun queueLiveChannelZap(entry: LiveChannelEntry) {
        pendingChannelZapTask?.let(handler::removeCallbacks)
        pendingChannelZapEntry = entry
        val task = Runnable {
            val selected = pendingChannelZapEntry
            pendingChannelZapTask = null
            pendingChannelZapEntry = null
            if (selected != null && !isFinishing) playLiveChannel(selected.channel, selected.sourceId)
        }
        pendingChannelZapTask = task
        handler.postDelayed(task, 120L)
    }

    private fun playLiveChannel(channel: ParsedChannel, sourceId: String? = null, isAutoStartFallback: Boolean = false) {
        if (!isAutoStartFallback) {
            autoStartInProgress = false
            autoStartFallbackQueue.clear()
        }
        if (channel.routes.isEmpty()) return
        routeMetadata = channel.routes
        routeInput.setText(channel.routes.joinToString("\n") { it.url })
        userAgentInput.setText(channel.route.userAgent.orEmpty())
        refererInput.setText(channel.route.referer.orEmpty())
        currentPlaybackTitle = channel.name
        currentVodId = null
        currentPlaybackYear = 0
        recordRecentLiveChannel(channel.name)
        currentEpisodeIndex = 0
        currentSourceId = sourceId
        livePlaybackSession = true
        liveGuard.isChecked = true
        beginPlayback(channel.name)
    }

    private fun showYouTubeHub() {
        val dialog = Dialog(this)
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(22), dp(16), dp(22), dp(16))
            background = GradientDrawable(GradientDrawable.Orientation.TL_BR,
                intArrayOf(Color.rgb(248, 252, 251), Color.rgb(232, 242, 241)))
        }
        val header = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        header.addView(label("YouTube · 大屏视频中心", 22, Color.rgb(36, 62, 68)),
            LinearLayout.LayoutParams(0, dp(48), 1f))
        header.addView(Button(this).apply {
            text = if (runCatching { GoogleOAuthTokenStore.loadRefreshToken(this@MainActivity) }.getOrNull() != null) "Google 已授权" else "Google 授权"
            isAllCaps = false
            setOnClickListener { startGoogleTvOAuth() }
        }, LinearLayout.LayoutParams(dp(132), dp(42)))
        header.addView(Button(this).apply {
            text = "关闭"
            isAllCaps = false
            setOnClickListener { dialog.dismiss() }
        }, LinearLayout.LayoutParams(dp(92), dp(42)))
        root.addView(header)

        val resultGrid = GridLayout(this).apply {
            columnCount = (resources.displayMetrics.widthPixels / dp(270)).coerceIn(2, 5)
            alignmentMode = GridLayout.ALIGN_BOUNDS
        }
        val searchRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(0, dp(10), 0, dp(10))
        }
        val searchInput = EditText(this).apply {
            hint = "搜索视频、频道或直播"
            setSingleLine(true)
            setTextColor(Color.rgb(36, 62, 68))
            setHintTextColor(Color.rgb(126, 149, 153))
            textSize = 16f
            setPadding(dp(14), dp(6), dp(14), dp(6))
            background = GradientDrawable().apply {
                cornerRadius = dp(10).toFloat()
                setColor(Color.rgb(250, 253, 252))
                setStroke(dp(1), Color.rgb(205, 221, 219))
            }
        }
        searchRow.addView(searchInput, LinearLayout.LayoutParams(0, dp(52), 1f))
        val searchButton = Button(this).apply {
            text = "搜索"
            isAllCaps = false
            setOnClickListener {
                val query = searchInput.text.toString().trim()
                if (query.isNotBlank()) loadYouTubeCards(dialog, resultGrid, query = query)
            }
        }
        searchRow.addView(searchButton, LinearLayout.LayoutParams(dp(112), dp(48)).apply {
            marginStart = dp(10)
        })
        root.addView(searchRow)

        val categoryRow = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        listOf(
            "分类精选" to "trending",
            "热门游戏" to "trending_gaming",
            "热门音乐" to "trending_music",
            "正在直播" to "live",
            "我的播放列表" to "my_playlists"
        ).forEach { (title, kiosk) ->
            categoryRow.addView(Button(this).apply {
                text = title
                isAllCaps = false
                textSize = 12f
                setOnClickListener {
                    if (kiosk == "my_playlists") loadYouTubeCards(dialog, resultGrid, myPlaylists = true)
                    else loadYouTubeCards(dialog, resultGrid, kioskId = kiosk)
                }
            }, LinearLayout.LayoutParams(0, dp(44), 1f).apply {
                marginEnd = dp(6)
            })
        }
        root.addView(categoryRow)

        val resultScroll = ScrollView(this).apply { isFillViewport = true }
        resultScroll.addView(resultGrid)
        root.addView(resultScroll, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f))
        dialog.setContentView(root)
        dialog.show()
        dialog.window?.apply {
            setBackgroundDrawableResource(android.R.color.transparent)
            setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
            setDimAmount(0.05f)
        }
        styleRemoteControls(root)
        searchInput.requestFocus()
        resultGrid.addView(label("选择分类或输入关键词，再主动点击搜索。", 15, Color.rgb(105, 132, 137)))
        searchInput.setOnEditorActionListener { _, _, _ ->
            val query = searchInput.text.toString().trim()
            if (query.isNotBlank()) loadYouTubeCards(dialog, resultGrid, query = query)
            true
        }
    }

    private fun startGoogleTvOAuth() {
        oauthFuture?.cancel(true)
        oauthFuture = oauthExecutor.submit {
            try {
                val authorization = GoogleTvOAuthClient.requestDeviceAuthorization()
                runOnUiThread {
                    val message = "请使用手机或电脑打开：\n${authorization.verificationUrl}\n\n输入此代码（区分大小写）：\n\n${authorization.userCode}\n\n授权有效期约 ${authorization.expiresInSeconds / 60} 分钟。保持电视此窗口开启，授权完成后会自动连接。"
                    oauthDialog = AlertDialog.Builder(this)
                        .setTitle("Google 官方设备授权")
                        .setMessage(message)
                        .setNegativeButton("取消", null)
                        .create()
                    oauthDialog?.setOnDismissListener { oauthFuture?.cancel(true) }
                    oauthDialog?.let { styleDialog(it); it.show() }
                }

                val deadline = System.currentTimeMillis() + authorization.expiresInSeconds * 1000L
                var interval = authorization.intervalSeconds.coerceAtLeast(5L)
                while (!Thread.currentThread().isInterrupted && System.currentTimeMillis() < deadline) {
                    Thread.sleep(interval * 1000L)
                    try {
                        val token = GoogleTvOAuthClient.pollDeviceAuthorization(authorization.deviceCode)
                        if (token != null) {
                            token.refreshToken?.let { GoogleOAuthTokenStore.saveRefreshToken(this, it) }
                            runOnUiThread {
                                oauthDialog?.dismiss()
                                oauthDialog = null
                                Toast.makeText(this, "Google 官方账号授权成功", Toast.LENGTH_LONG).show()
                            }
                            return@submit
                        }
                    } catch (_: GoogleOAuthSlowDownException) {
                        interval += 5L
                    }
                }
                if (!Thread.currentThread().isInterrupted) {
                    runOnUiThread {
                        oauthDialog?.dismiss()
                        oauthDialog = null
                        Toast.makeText(this, "Google 授权已超时，请重新尝试", Toast.LENGTH_LONG).show()
                    }
                }
            } catch (_: InterruptedException) {
                Thread.currentThread().interrupt()
            } catch (failure: Exception) {
                runOnUiThread {
                    oauthDialog?.dismiss()
                    oauthDialog = null
                    Toast.makeText(this, "Google 授权失败：${failure.message}", Toast.LENGTH_LONG).show()
                }
            }
        }
    }

    private fun loadYouTubeCards(
        dialog: Dialog,
        resultGrid: GridLayout,
        query: String? = null,
        kioskId: String? = null,
        myPlaylists: Boolean = false
    ) {
        resultGrid.removeAllViews()
        resultGrid.addView(label("正在加载 YouTube 内容…", 15, Color.rgb(105, 132, 137)),
            GridLayout.LayoutParams().apply {
                width = ViewGroup.LayoutParams.MATCH_PARENT
                height = dp(64)
                columnSpec = GridLayout.spec(0, resultGrid.columnCount)
            })
        io.execute {
            val result = runCatching {
                when {
                    myPlaylists -> OfficialYouTubeProvider.myPlaylists(this)
                    !query.isNullOrBlank() -> OfficialYouTubeProvider.search(query)
                    else -> OfficialYouTubeProvider.browse(kioskId ?: "trending")
                }
            }
            runOnUiThread {
                if (!dialog.isShowing) return@runOnUiThread
                resultGrid.removeAllViews()
                result.onSuccess { items ->
                    if (items.isEmpty()) {
                        resultGrid.addView(label("暂时没有可显示的视频", 15, Color.rgb(105, 132, 137)))
                    } else items.forEach { item ->
                        val card = Button(this).apply {
                            text = item.title
                            isAllCaps = false
                            textSize = 14f
                            gravity = Gravity.CENTER_VERTICAL
                            setPadding(dp(14), dp(8), dp(14), dp(8))
                            setTextColor(Color.rgb(43, 68, 74))
                            background = GradientDrawable(GradientDrawable.Orientation.TL_BR,
                                intArrayOf(Color.rgb(250, 253, 252), Color.rgb(237, 245, 244))).apply {
                                cornerRadius = dp(12).toFloat()
                                setStroke(dp(1), Color.rgb(205, 221, 219))
                            }
                            setOnClickListener {
                                dialog.dismiss()
                                playYouTubeUrl(item.title, item.url)
                            }
                        }
                        resultGrid.addView(card, GridLayout.LayoutParams().apply {
                            width = dp(250)
                            height = dp(104)
                            setMargins(dp(7), dp(7), dp(7), dp(7))
                            columnSpec = GridLayout.spec(GridLayout.UNDEFINED, 1f)
                        })
                    }
                }.onFailure { failure ->
                    resultGrid.addView(label("加载失败：${failure.message}", 14, Color.rgb(255, 170, 170)))
                    val fallbackQuery = query?.takeIf { it.isNotBlank() } ?: "popular videos"
                    val officialUrl = "https://www.youtube.com/results?search_query=" +
                        java.net.URLEncoder.encode(fallbackQuery, "UTF-8")
                    resultGrid.addView(Button(this).apply {
                        text = "复制官方搜索地址（故障回退）"
                        isAllCaps = false
                        setOnClickListener {
                            val clipboard = getSystemService(android.content.Context.CLIPBOARD_SERVICE) as android.content.ClipboardManager
                            clipboard.setPrimaryClip(android.content.ClipData.newPlainText("YouTube 官方搜索地址", officialUrl))
                            Toast.makeText(this@MainActivity, "官方搜索地址已复制，可粘贴到浏览器打开", Toast.LENGTH_LONG).show()
                        }
                    }, GridLayout.LayoutParams().apply {
                        width = ViewGroup.LayoutParams.MATCH_PARENT
                        height = dp(48)
                        columnSpec = GridLayout.spec(0, resultGrid.columnCount)
                    })
                }
                styleRemoteControls(resultGrid)
            }
        }
    }

    private fun showYouTubeBrowse(kioskId: String, title: String) {
        showYouTubeHub()
    }

    private fun showYouTubeSearch() {
        showYouTubeHub()
    }

    private fun playYouTubeUrl(title: String, url: String) {
        val videoId = OfficialYouTubeProvider.videoId(url)
        if (videoId == null) {
            Toast.makeText(this, "无效的 YouTube 视频地址", Toast.LENGTH_LONG).show()
            return
        }
        currentPlaybackTitle = title
        updateStatus("正在打开 YouTube 官方 IFrame 播放器")
        val player = WebView(this).apply {
            setBackgroundColor(Color.BLACK)
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.mediaPlaybackRequiresUserGesture = false
            webViewClient = WebViewClient()
            webChromeClient = WebChromeClient()
        }
        youtubePlayerWebView = player
        val html = """
            <!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
            <style>html,body,#player{margin:0;width:100%;height:100%;background:#000;overflow:hidden}</style>
            </head><body><div id="player"></div><script>
            var tag=document.createElement('script');tag.src="https://www.youtube.com/iframe_api";
            document.head.appendChild(tag);
            var player;
            function onYouTubeIframeAPIReady(){player=new YT.Player('player',{
              width:'100%',height:'100%',videoId:'$videoId',
              playerVars:{autoplay:1,controls:1,playsinline:1,rel:0,origin:'https://www.youtube.com'}
            });}
            </script></body></html>
        """.trimIndent()
        val dialog = AlertDialog.Builder(this)
            .setTitle(title)
            .setView(player)
            .setNegativeButton("关闭", null)
            .create()
        dialog.setOnDismissListener {
            player.stopLoading()
            player.loadUrl("about:blank")
            player.destroy()
            if (youtubePlayerWebView === player) youtubePlayerWebView = null
        }
        dialog.setOnShowListener {
            dialog.window?.setLayout(ViewGroup.LayoutParams.MATCH_PARENT, dp(520))
        }
        dialog.show()
        dialog.window?.setLayout(ViewGroup.LayoutParams.MATCH_PARENT, dp(520))
        player.loadDataWithBaseURL("https://www.youtube.com", html, "text/html", "UTF-8", null)
    }

    private fun startQrSourceTransfer() {
        runCatching {
            qrTransferServer?.stop()
            QrSourceTransferServer(this) { payload ->
                val saved = runCatching {
                    when (payload) {
                        is TransferPayload.Subscription -> sourceManager.add(
                            payload.name, payload.kind, payload.url, payload.allowLanHttp
                        )
                        is TransferPayload.Cloud -> sourceManager.addWebDav(
                            payload.name, payload.url, payload.username, payload.password,
                            payload.allowLanHttp, payload.rememberCredentials
                        )
                    }
                }.isSuccess
                runOnUiThread {
                    showNonFocusQrTransferHint(
                        if (saved) when (payload) {
                            is TransferPayload.Subscription -> if (payload.destination == "live") {
                                "已归位到电视直播"
                            } else {
                                "已归位到影视点播"
                            }
                            is TransferPayload.Cloud -> "已归位到 设置 → 我的资源 → 云盘"
                        } else {
                            "未完成安全归位，内容未保存；请检查地址与授权"
                        }
                    )
                }
                saved
            }.also { server ->
                qrTransferServer = server
                val address = server.start()
                val displayAddress = runCatching {
                    java.net.URL(address).let { it.host + ":" + it.port }
                }.getOrDefault("电视局域网地址")
                val content = LinearLayout(this).apply {
                    orientation = LinearLayout.VERTICAL
                    gravity = Gravity.CENTER
                    setPadding(dp(20), dp(12), dp(20), dp(8))
                    addView(ImageView(this@MainActivity).apply {
                        setImageBitmap(server.qrBitmap(640))
                        adjustViewBounds = true
                        scaleType = ImageView.ScaleType.FIT_CENTER
                        contentDescription = "VELA 安全归位二维码"
                    }, LinearLayout.LayoutParams(dp(300), dp(300)))
                    addView(label("手机与电视连接同一 Wi-Fi 后扫码", 15, Color.rgb(43, 68, 74)).apply {
                        gravity = Gravity.CENTER
                        setPadding(0, dp(8), 0, dp(6))
                    })
                    addView(label("局域网地址：$displayAddress", 11, Color.rgb(105, 132, 137)).apply {
                        gravity = Gravity.CENTER
                    })
                    addView(label("跨网段或访客 Wi-Fi 不可直连；仅限可信家庭 LAN，无公网中转", 10, Color.rgb(105, 132, 137)).apply {
                        gravity = Gravity.CENTER
                        setPadding(0, dp(5), 0, 0)
                    })
                    addView(label("本地纯 JS 加密 · 5 分钟有效 · 保存成功自动归位", 11, Color.rgb(98, 213, 199)).apply {
                        gravity = Gravity.CENTER
                        setPadding(0, dp(8), 0, 0)
                    })
                    addView(label("不打断当前播放，不抢遥控器焦点", 11, Color.rgb(105, 132, 137)).apply {
                        gravity = Gravity.CENTER
                        setPadding(0, dp(4), 0, 0)
                    })
                }
                qrTransferDialog = AlertDialog.Builder(this)
                    .setTitle("VELA · 扫码安全归位")
                    .setView(content)
                    .setNegativeButton("关闭") { _, _ -> stopQrSourceTransfer() }
                    .create()
                qrTransferDialog?.setOnDismissListener { stopQrSourceTransfer() }
                qrTransferDialog?.let { styleDialog(it); it.show() }
                handler.postDelayed({
                    if (qrTransferServer === server) {
                        qrTransferDialog?.dismiss()
                        stopQrSourceTransfer()
                        showNonFocusQrTransferHint("扫码配对已过期，请重新开启")
                    }
                }, 5 * 60 * 1000L)
            }
        }.onFailure {
            qrTransferServer?.stop()
            qrTransferServer = null
            showNonFocusQrTransferHint("无法开启扫码归位，请确认电视已连接局域网")
        }
    }

    private fun stopQrSourceTransfer() {
        qrTransferServer?.stop()
        qrTransferServer = null
        qrTransferDialog = null
    }

    private fun showNonFocusQrTransferHint(message: String) {
        val root = (qrTransferDialog?.window?.decorView as? android.widget.FrameLayout)
            ?: (window.decorView as? android.widget.FrameLayout)
        if (root == null) {
            Toast.makeText(this, message, Toast.LENGTH_SHORT).show()
            return
        }
        root.findViewWithTag<View>("vela-qr-transfer-hint")?.let { root.removeView(it) }
        val hint = TextView(this).apply {
            tag = "vela-qr-transfer-hint"
            text = message
            textSize = 13f
            setTextColor(Color.WHITE)
            gravity = Gravity.CENTER
            setPadding(dp(18), dp(11), dp(18), dp(11))
            maxWidth = dp(340)
            isFocusable = false
            isFocusableInTouchMode = false
            isClickable = false
            importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO
            elevation = dp(8).toFloat()
            background = android.graphics.drawable.GradientDrawable().apply {
                setColor(Color.rgb(26, 43, 55))
                setStroke(dp(1), Color.rgb(98, 213, 199))
                cornerRadius = dp(14).toFloat()
            }
        }
        val params = android.widget.FrameLayout.LayoutParams(
            android.view.ViewGroup.LayoutParams.WRAP_CONTENT,
            android.view.ViewGroup.LayoutParams.WRAP_CONTENT,
            Gravity.TOP or Gravity.CENTER_HORIZONTAL
        ).apply {
            topMargin = dp(22)
            leftMargin = dp(16)
            rightMargin = dp(16)
        }
        root.addView(hint, params)
        hint.postDelayed({
            if (hint.parent === root) root.removeView(hint)
        }, 3000L)
    }

    private fun chooseSourceKind() {
        AlertDialog.Builder(this).setTitle("选择添加类型")
            .setItems(arrayOf("M3U / TXT 直播源", "CMS JSON 点播接口", "我的网盘（WebDAV / OpenList）")) { _, which ->
                showAddSourceDialog(when (which) {
                    0 -> "M3U"
                    1 -> "CMS_JSON"
                    else -> "WEBDAV"
                })
            }.setNegativeButton("取消", null).show()
    }

    private fun showAddSourceDialog(kind: String) {
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(8), dp(20), 0)
        }
        val name = EditText(this).apply { hint = "名称（可选）" }
        val url = EditText(this).apply {
            hint = if (kind == "WEBDAV") "WebDAV 地址，例如 https://nas.example/dav/" else "粘贴订阅 URL"
            inputType = android.text.InputType.TYPE_CLASS_TEXT or android.text.InputType.TYPE_TEXT_VARIATION_URI
        }
        box.addView(name)
        box.addView(url)
        val allowLanHttp = CheckBox(this).apply {
            text = "我确认此源属于可信家庭局域网，允许 HTTP 访问 RFC1918 私网与 .local 主机"
            isChecked = false
        }
        box.addView(allowLanHttp)
        val username = if (kind == "WEBDAV") EditText(this).apply {
            hint = "用户名（可留空）"
            setSingleLine(true)
        } else null
        val password = if (kind == "WEBDAV") EditText(this).apply {
            hint = "密码（仅本次会话，除非主动勾选记住）"
            inputType = android.text.InputType.TYPE_CLASS_TEXT or android.text.InputType.TYPE_TEXT_VARIATION_PASSWORD
            setSingleLine(true)
        } else null
        val rememberCredentials = if (kind == "WEBDAV") CheckBox(this).apply {
            text = "记住此 NAS 凭据（Android Keystore 加密，仅保存于本机）"
            isChecked = false
        } else null
        username?.let(box::addView)
        password?.let(box::addView)
        rememberCredentials?.let(box::addView)
        val title = when (kind) {
            "M3U" -> "导入直播源"
            "CMS_JSON" -> "导入 CMS JSON"
            else -> "挂载私人网盘"
        }
        AlertDialog.Builder(this).setTitle(title)
            .setView(box).setPositiveButton("保存") { _, _ ->
                runCatching {
                    if (kind == "WEBDAV") {
                        sourceManager.addWebDav(
                            name.text.toString(),
                            url.text.toString().trim(),
                            username?.text?.toString().orEmpty(),
                            password?.text?.toString().orEmpty(),
                            allowLanHttp.isChecked,
                            rememberCredentials?.isChecked == true
                        )
                    } else {
                        sourceManager.add(name.text.toString(), kind, url.text.toString().trim(), allowLanHttp.isChecked)
                    }
                }.onSuccess {
                    Toast.makeText(this, if (kind == "WEBDAV") if (rememberCredentials?.isChecked == true) "NAS 凭据已使用 Android Keystore 加密保存" else "NAS 凭据仅保留在当前会话" else "已添加订阅源", Toast.LENGTH_SHORT).show()
                    showSourceManager()
                }.onFailure {
                    Toast.makeText(this, it.message ?: "保存失败", Toast.LENGTH_LONG).show()
                }
            }.setNegativeButton("取消", null).show()
    }

    private fun browseWebDav(source: VelaSource, folderUrl: String) {
        if (!source.enabled) {
            Toast.makeText(this, "该网盘挂载已停用", Toast.LENGTH_SHORT).show()
            return
        }
        val credentials = sourceManager.webDavCredentials(source)
        if (credentials != null) {
            browseWebDavAuthorized(source, folderUrl, credentials.first, credentials.second)
            return
        }
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(8), dp(20), 0)
        }
        val usernameInput = EditText(this).apply { hint = "NAS 用户名（可留空）"; setSingleLine(true) }
        val passwordInput = EditText(this).apply {
            hint = "NAS 密码"
            inputType = android.text.InputType.TYPE_CLASS_TEXT or android.text.InputType.TYPE_TEXT_VARIATION_PASSWORD
            setSingleLine(true)
        }
        val remember = CheckBox(this).apply {
            text = "记住此 NAS 凭据（Android Keystore 加密）"
            isChecked = false
        }
        box.addView(usernameInput)
        box.addView(passwordInput)
        box.addView(remember)
        AlertDialog.Builder(this).setTitle("重新授权 NAS")
            .setMessage("凭据未保存或无法解密。请重新输入；不勾选时仅保留在当前应用会话。")
            .setView(box)
            .setPositiveButton("连接") { _, _ ->
                runCatching {
                    sourceManager.saveWebDavCredentials(
                        source.id, source.config.optString("url"),
                        usernameInput.text.toString(), passwordInput.text.toString(), remember.isChecked
                    )
                }.onSuccess {
                    browseWebDavAuthorized(source, folderUrl, usernameInput.text.toString(), passwordInput.text.toString())
                }.onFailure {
                    Toast.makeText(this, "NAS 授权保存失败：${it.message}", Toast.LENGTH_LONG).show()
                }
            }.setNegativeButton("取消", null).show().also { styleDialog(it) }
    }

    private fun browseWebDavAuthorized(source: VelaSource, folderUrl: String, username: String, password: String) {
        updateStatus("正在读取网盘目录…")
        io.execute {
            val result = runCatching { WebDavClient.list(folderUrl, username, password, source.id) }
            runOnUiThread {
                result.onSuccess { entries ->
                    sourceManager.updateRefreshResult(source.id, "成功", entries.size)
                    val current = folderUrl.trimEnd('/')
                    val rootUrl = source.config.optString("url").trimEnd('/')
                    val rows = mutableListOf<Pair<String, WebDavEntry?>>()
                    if (current != rootUrl) {
                        val parent = runCatching { java.net.URI(current + "/").resolve("../") }.getOrNull()
                        val rootUri = runCatching { java.net.URI(rootUrl) }.getOrNull()
                        if (parent != null && rootUri != null && parent.host == rootUri.host &&
                            parent.path.startsWith(rootUri.path.trimEnd('/') + "/")) {
                            rows += "⬆️  .." to WebDavEntry("..", parent.toString(), true)
                        }
                    }
                    entries.forEach { entry ->
                        val icon = when {
                            entry.isCollection -> "📁"
                            entry.isPlayableMedia -> "🎬"
                            else -> "📄"
                        }
                        val size = if (entry.sizeBytes > 0) " · ${entry.sizeBytes / (1024 * 1024)} MB" else ""
                        rows += "$icon  ${entry.name}$size" to entry
                    }
                    if (rows.isEmpty()) {
                        Toast.makeText(this, "当前目录为空", Toast.LENGTH_SHORT).show()
                        return@onSuccess
                    }
                    val dialog = Dialog(this)
                    val root = LinearLayout(this).apply {
                        orientation = LinearLayout.VERTICAL
                        setPadding(dp(18), dp(14), dp(18), dp(14))
                        background = GradientDrawable(GradientDrawable.Orientation.TL_BR,
                            intArrayOf(Color.rgb(248, 252, 251), Color.rgb(232, 242, 241)))
                    }
                    val header = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL; gravity = Gravity.CENTER_VERTICAL }
                    header.addView(label("${source.name} · 私人影院", 20, Color.rgb(36, 62, 68)),
                        LinearLayout.LayoutParams(0, dp(48), 1f))
                    header.addView(Button(this).apply {
                        text = "设置海报刮削"
                        isAllCaps = false
                        setOnClickListener {
                            val input = EditText(this@MainActivity).apply {
                                hint = "TMDB Read Access Token"
                                setSingleLine(true)
                                setText(PosterScraper.token(this@MainActivity))
                            }
                            AlertDialog.Builder(this@MainActivity).setTitle("海报与简介匹配")
                                .setMessage("可选：填写自己的 TMDB Read Access Token。凭据仅保存在本机；未配置时使用文件名和深空蓝默认封面。")
                                .setView(input).setPositiveButton("保存") { _, _ ->
                                    PosterScraper.saveToken(this@MainActivity, input.text.toString())
                                    dialog.dismiss()
                                    browseWebDav(source, folderUrl)
                                }.setNegativeButton("取消", null).show().also { styleDialog(it) }
                        }
                    }, LinearLayout.LayoutParams(dp(142), dp(42)))
                    root.addView(header)
                    val scroll = ScrollView(this).apply { isFillViewport = true }
                    val grid = GridLayout(this).apply {
                        columnCount = (resources.displayMetrics.widthPixels / dp(190)).coerceIn(2, 6)
                        useDefaultMargins = false
                    }
                    rows.forEach { (rowTitle, entry) ->
                        if (entry == null) return@forEach
                        val card = LinearLayout(this).apply {
                            orientation = LinearLayout.VERTICAL
                            isFocusable = true
                            isFocusableInTouchMode = true
                            isClickable = true
                            setPadding(dp(7), dp(7), dp(7), dp(8))
                            background = GradientDrawable().apply {
                                cornerRadius = dp(10).toFloat()
                                setColor(Color.rgb(250, 253, 252))
                                setStroke(dp(1), Color.rgb(205, 221, 219))
                            }
                        }
                        val cover = FrameLayout(this).apply {
                            background = GradientDrawable(GradientDrawable.Orientation.TL_BR,
                                intArrayOf(Color.rgb(232, 242, 241), Color.rgb(218, 233, 231)))
                        }
                        val poster = ImageView(this).apply {
                            scaleType = ImageView.ScaleType.CENTER_CROP
                            contentDescription = entry.name
                            tag = entry.url
                        }
                        cover.addView(poster, FrameLayout.LayoutParams(
                            FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT))
                        val fallback = label(if (entry.isCollection) "📁" else "VELA", 22, Color.rgb(104, 145, 149)).apply {
                            gravity = Gravity.CENTER
                        }
                        cover.addView(fallback, FrameLayout.LayoutParams(
                            FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT))
                        card.addView(cover, LinearLayout.LayoutParams(
                            LinearLayout.LayoutParams.MATCH_PARENT, dp(176)))
                        val parsed = if (entry.isPlayableMedia) PosterScraper.parseFileName(entry.name) else entry.name to 0
                        val titleView = label(parsed.first, 13, Color.rgb(43, 68, 74)).apply {
                            maxLines = 2
                            ellipsize = android.text.TextUtils.TruncateAt.END
                            setPadding(dp(2), dp(7), dp(2), dp(2))
                        }
                        card.addView(titleView)
                        val metaView = label(if (entry.isCollection) "文件夹" else if (parsed.second > 0) parsed.second.toString() else "本地片库", 10, Color.rgb(112, 139, 143))
                        card.addView(metaView)
                        if (entry.isPlayableMedia) {
                            io.execute {
                                val metadata = PosterScraper.lookup(this, entry.name)
                                runOnUiThread {
                                    if (poster.tag == entry.url) {
                                        if (metadata.posterUrl.isNotBlank()) {
                                            loadCmsPoster(metadata.posterUrl, poster)
                                            fallback.visibility = View.GONE
                                        }
                                        titleView.text = metadata.title
                                        metaView.text = listOfNotNull(
                                            metadata.year.takeIf { it > 0 }?.toString(),
                                            metadata.rating.takeIf { it.isNotBlank() }?.let { "★ $it" },
                                            metadata.overview.takeIf { it.isNotBlank() }?.take(48)
                                        ).joinToString(" · ").ifBlank { "未匹配 · 文件名回退" }
                                    }
                                }
                            }
                        }
                        card.setOnClickListener {
                            if (entry.isCollection) browseWebDav(source, entry.url)
                            else if (entry.isPlayableMedia) {
                                AlertDialog.Builder(this).setTitle(entry.name)
                                    .setItems(arrayOf("立即播放", "下载离线")) { _, action ->
                                        if (action == 0) playWebDavFile(source, entry, username, password)
                                        else downloadWebDavFile(source, entry, username, password)
                                    }.setNegativeButton("取消", null).show().also { styleDialog(it) }
                            } else Toast.makeText(this, "暂不支持此文件格式", Toast.LENGTH_SHORT).show()
                        }
                        grid.addView(card, GridLayout.LayoutParams().apply {
                            width = dp(164); height = dp(246)
                            setMargins(dp(5), dp(6), dp(5), dp(6))
                            columnSpec = GridLayout.spec(GridLayout.UNDEFINED, 1f)
                        })
                        styleRemoteControls(card)
                    }
                    scroll.addView(grid)
                    root.addView(scroll, LinearLayout.LayoutParams(
                        LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f))
                    dialog.setContentView(root)
                    dialog.show()
                    dialog.window?.apply {
                        setBackgroundDrawableResource(android.R.color.transparent)
                        setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
                    }
                    styleRemoteControls(root)
                    grid.getChildAt(0)?.requestFocus()
                }.onFailure { failure ->
                    sourceManager.updateRefreshResult(source.id, "失败", error = failure.message ?: "WebDAV 读取失败")
                    Toast.makeText(this, "网盘读取失败：${failure.message}", Toast.LENGTH_LONG).show()
                }
            }
        }
    }

    private fun downloadWebDavFile(source: VelaSource, entry: WebDavEntry, username: String, password: String) {
        if (!NetworkCompat.isUrlAllowed(entry.url, source.id)) {
            Toast.makeText(this, "安全策略已阻止未获逐源授权的 HTTP 下载", Toast.LENGTH_LONG).show()
            return
        }
        val safeName = entry.name.map { if (it.isLetterOrDigit() || it in " ._-()") it else '_' }
            .joinToString("").take(120).ifBlank { "vela-download" }
        val destination = java.io.File(
            getExternalFilesDir(android.os.Environment.DIRECTORY_MOVIES) ?: filesDir,
            safeName
        )
        io.execute {
            val result = runCatching {
                WebDavClient.download(entry.url, username, password, source.id, destination)
            }
            runOnUiThread {
                result.onSuccess {
                    Toast.makeText(this, "下载完成：${destination.name}", Toast.LENGTH_LONG).show()
                }.onFailure { failure ->
                    Toast.makeText(this, "下载失败：${failure.message}", Toast.LENGTH_LONG).show()
                }
            }
        }
    }

    private fun playWebDavFile(source: VelaSource, entry: WebDavEntry, username: String, password: String) {
        val authorization = if (username.isNotBlank() || password.isNotBlank()) {
            WebDavClient.basicAuthHeader(username, password)
        } else ""
        routeInput.setText(entry.url)
        userAgentInput.setText("")
        refererInput.setText("")
        routeMetadata = listOf(ParsedRoute(entry.url, authorization = authorization))
        currentPlaybackTitle = entry.name
        currentPlaybackYear = 0
        currentEpisodeIndex = 0
        currentEpisodeUrls = emptyList()
        currentSourceId = source.id
        livePlaybackSession = false
        liveGuard.isChecked = false
        beginPlayback(entry.name)
    }

    private fun browseSource(source: VelaSource) {
        if (source.kind == "WEBDAV") {
            browseWebDav(source, source.config.optString("url"))
            return
        }
        if (!source.enabled) {
            Toast.makeText(this, "该订阅源已禁用，请先启用", Toast.LENGTH_SHORT).show()
            return
        }
        Toast.makeText(this, "正在拉取：${source.name}", Toast.LENGTH_SHORT).show()
        io.execute {
            val result = runCatching {
                val url = source.config.getString("url")
                if (source.kind == "M3U") M3UParser.parse(SourceHttp.get(url, sourceId = source.id), source.id) else emptyList()
            }
            runOnUiThread {
                if (source.kind == "M3U") {
                    result.onSuccess { channels ->
                        if (channels.isEmpty()) Toast.makeText(this, "没有解析到频道", Toast.LENGTH_LONG).show()
                        else AlertDialog.Builder(this).setTitle("${source.name} · ${channels.size} 个频道")
                            .setItems(channels.map { "${it.group}  ·  ${it.name}" }.toTypedArray()) { _, which ->
                                val channel = channels[which]
                                routeInput.setText(channel.route.url)
                                userAgentInput.setText(channel.route.userAgent.orEmpty())
                                refererInput.setText(channel.route.referer.orEmpty())
                                currentPlaybackTitle = channel.name; currentPlaybackYear = 0; currentEpisodeIndex = 0
                                currentSourceId = source.id
                                livePlaybackSession = true
                                liveGuard.isChecked = true
                                beginPlayback()
                            }.setNegativeButton("关闭", null).show()
                    }.onFailure { Toast.makeText(this, "拉取失败：${it.message}", Toast.LENGTH_LONG).show() }
                } else showCmsBrowser(source)
            }
        }
    }

    private fun showCmsSourcePicker(category: String) {
        val sources = sourceManager.all().filter { it.enabled && it.kind == "CMS_JSON" }
        if (sources.isEmpty()) {
            val manifest = sourceManager.all().firstOrNull { it.enabled && it.kind == "VOD_MANIFEST" }
            if (manifest != null) showVodManifest(manifest, category)
            else {
                Toast.makeText(this, "目前没有可用的默认点播源；可在源管理中添加自己的 CMS 源", Toast.LENGTH_LONG).show()
                showSourceManager()
            }
            return
        }
        val rememberedId = getSharedPreferences("vela_vod_preferences", MODE_PRIVATE).getString("preferred_source_id", null)
        val preferred = sources.firstOrNull { it.id == rememberedId } ?: sources.first()
        // Reuse the last successful source; do not ask the user to choose a source on every entry.
        showCmsBrowser(preferred)
    }

    private fun showVodManifest(source: VelaSource, category: String) {
        io.execute {
            val result = runCatching { SourceHttp.get(source.config.getString("url"), sourceId = source.id) }
            runOnUiThread {
                result.onSuccess { manifestJson ->
                    val providers = VodManifestParser.parse(manifestJson)
                    val health = VodManifestParser.healthSummary(manifestJson)
                    if (providers.isEmpty()) {
                        val detail = if (health.isEmpty()) "当前清单没有真实首帧验证通过的默认线路。" else health.joinToString("\n")
                        AlertDialog.Builder(this).setTitle("来源健康度 · 暂无默认可播源")
                            .setMessage(detail + "\n\n接口可访问不等于媒体可播放；未验证的候选源不会自动启用。")
                            .setPositiveButton("添加本机源") { _, _ -> showSourceManager() }
                            .setNegativeButton("关闭", null).show().also { styleDialog(it) }
                    } else {
                        val provider = providers.first()
                        Toast.makeText(this, "已自动选择真实首帧验证线路：" + provider.name, Toast.LENGTH_SHORT).show()
                        showCmsBrowser(source.copy(name = provider.name, kind = "CMS_JSON", config = JSONObject().put("url", provider.api)))
                    }
                }.onFailure { error ->
                    Toast.makeText(this, "影视源清单读取失败：" + (error.message ?: "未知错误"), Toast.LENGTH_LONG).show()
                }
            }
        }
    }
    private fun showCmsBrowser(source: VelaSource) {
        val baseUrl = source.config.optString("url")
        AlertDialog.Builder(this).setTitle("${source.name} · CMS JSON")
            .setItems(arrayOf("浏览影片分类", "搜索影片")) { _, which ->
                if (which == 0) io.execute {
                    val result = runCatching { CmsApiClient.categories(baseUrl, source.id) }
                    runOnUiThread {
                        result.onSuccess { categories ->
                            AlertDialog.Builder(this).setTitle("选择影片分类")
                                .setItems(categories.map { it.name }.toTypedArray()) { _, index ->
                                    val category = categories[index]
                                    io.execute {
                                        val items = runCatching { CmsApiClient.categoryItems(baseUrl, category.id) }
                                        runOnUiThread { items.onSuccess { showCmsItems(source, it) }
                                            .onFailure { Toast.makeText(this, "分类加载失败：${it.message}", Toast.LENGTH_LONG).show() } }
                                    }
                                }.setNegativeButton("关闭", null).show()
                        }.onFailure { Toast.makeText(this, "分类获取失败：${it.message}", Toast.LENGTH_LONG).show() }
                    }
                } else showCmsSearch(source)
            }.setNegativeButton("返回", null).show()
    }

    private fun showCmsSearch(source: VelaSource) {
        val input = EditText(this).apply { hint = "输入影片名称"; setSingleLine(true) }
        AlertDialog.Builder(this).setTitle("搜索影片").setView(input)
            .setPositiveButton("搜索") { _, _ ->
                val keyword = input.text.toString().trim()
                if (keyword.isNotEmpty()) io.execute {
                    val result = runCatching { CmsApiClient.search(source.config.getString("url"), keyword) }
                    runOnUiThread { result.onSuccess { showCmsItems(source, it) }
                        .onFailure { Toast.makeText(this, "搜索失败：${it.message}", Toast.LENGTH_LONG).show() } }
                }
            }.setNegativeButton("取消", null).show()
    }

    private val cmsDetailCache = mutableMapOf<String, List<CmsEpisodeLine>>()

    private fun showCmsItems(source: VelaSource, items: List<CmsVodItem>, allowDetail: Boolean = true, title: String = "精选影视") {
        if (items.isEmpty()) {
            Toast.makeText(this, "没有找到影片", Toast.LENGTH_SHORT).show()
            return
        }
        if (!allowDetail) {
            Toast.makeText(this, "不显示只有海报、没有真实播放地址的目录条目。", Toast.LENGTH_LONG).show()
            return
        }
        val missing = items.filter { "${source.id}::${it.id}" !in cmsDetailCache }
        if (missing.isNotEmpty()) {
            Toast.makeText(this, "正在核验影片真实播放地址…", Toast.LENGTH_SHORT).show()
            io.execute {
                val playable = items.mapNotNull { item ->
                    val key = "${source.id}::${item.id}"
                    val lines = cmsDetailCache[key] ?: runCatching {
                        CmsApiClient.detail(source.config.getString("url"), item.id, source.id)
                    }.getOrNull()
                    val hasStream = lines?.any { line -> line.episodes.any { episode ->
                        runCatching {
                            val resolved = java.net.URL(java.net.URL(source.config.getString("url")), episode.second)
                            resolved.protocol == "http" || resolved.protocol == "https"
                        }.getOrDefault(false)
                    } } == true
                    if (hasStream && lines != null) {
                        cmsDetailCache[key] = lines
                        item
                    } else null
                }
                runOnUiThread {
                    if (playable.isEmpty()) Toast.makeText(this, "当前分类没有核验到可播放影片；已隐藏纯海报条目。", Toast.LENGTH_LONG).show()
                    else showCmsItems(source, playable, allowDetail = true, title = title)
                }
            }
            return
        }

        val dialog = Dialog(this)
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(14), dp(20), dp(14))
            background = GradientDrawable(GradientDrawable.Orientation.TL_BR,
                intArrayOf(Color.rgb(248, 252, 251), Color.rgb(231, 241, 240)))
        }
        val header = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        header.addView(label("${title} · ${items.size} 部", 21, Color.rgb(36, 62, 68)),
            LinearLayout.LayoutParams(0, dp(48), 1f))
        header.addView(Button(this).apply {
            text = "关闭"
            isAllCaps = false
            setOnClickListener { dialog.dismiss() }
        }, LinearLayout.LayoutParams(dp(92), dp(42)))
        root.addView(header)

        val scroll = ScrollView(this).apply { isFillViewport = true }
        val grid = GridLayout(this).apply {
            columnCount = (resources.displayMetrics.widthPixels / dp(178)).coerceIn(3, 7)
            alignmentMode = GridLayout.ALIGN_BOUNDS
            useDefaultMargins = false
        }
        items.forEach { item ->
            val card = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                isFocusable = true
                isFocusableInTouchMode = true
                isClickable = true
                setPadding(dp(7), dp(7), dp(7), dp(8))
                background = GradientDrawable().apply {
                    cornerRadius = dp(12).toFloat()
                    setColor(Color.rgb(250, 253, 252))
                    setStroke(dp(1), Color.rgb(205, 221, 219))
                }
                setOnClickListener {
                    if (!allowDetail) {
                        Toast.makeText(this@MainActivity, "这是公开海报目录；当前没有已验证的播放接口，请添加可用 CMS JSON 源。", Toast.LENGTH_LONG).show()
                        return@setOnClickListener
                    }
                    dialog.dismiss()
                    val lines = cmsDetailCache.remove("${source.id}::${item.id}")
                    if (lines != null) showCmsDetailPage(source, item, lines)
                    else Toast.makeText(this@MainActivity, "播放信息缓存失效，请重新载入分类。", Toast.LENGTH_LONG).show()
                }
            }
            val poster = ImageView(this).apply {
                scaleType = ImageView.ScaleType.CENTER_CROP
                contentDescription = item.name
                setBackgroundColor(Color.rgb(232, 242, 241))
                tag = item.posterUrl
            }
            card.addView(poster, LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, dp(172)))
            if (item.posterUrl.startsWith("https://") || item.posterUrl.startsWith("http://")) {
                loadCmsPoster(item.posterUrl, poster)
            } else {
                poster.setImageDrawable(GradientDrawable(GradientDrawable.Orientation.TL_BR,
                    intArrayOf(Color.rgb(232, 242, 241), Color.rgb(218, 233, 231))))
            }
            card.addView(label(item.name, 14, Color.rgb(43, 68, 74)).apply {
                maxLines = 2
                ellipsize = android.text.TextUtils.TruncateAt.END
                setPadding(dp(2), dp(8), dp(2), dp(2))
            })
            val metadata = listOfNotNull(
                item.year.takeIf { it > 0 }?.toString(),
                item.score.takeIf { it.isNotBlank() }?.let { "评分 $it" },
                item.remarks.takeIf { it.isNotBlank() }
            ).joinToString(" · ")
            card.addView(label(metadata.ifBlank { "影视资源" }, 10, Color.rgb(112, 139, 143)).apply {
                maxLines = 1
                ellipsize = android.text.TextUtils.TruncateAt.END
                setPadding(dp(2), dp(3), dp(2), 0)
            })
            grid.addView(card, GridLayout.LayoutParams().apply {
                width = dp(156)
                height = dp(242)
                setMargins(dp(6), dp(7), dp(6), dp(7))
                columnSpec = GridLayout.spec(GridLayout.UNDEFINED, 1f)
            })
            styleRemoteControls(card)
        }
        scroll.addView(grid)
        root.addView(scroll, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f))
        dialog.setContentView(root)
        dialog.show()
        dialog.window?.apply {
            setBackgroundDrawableResource(android.R.color.transparent)
            setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
            setDimAmount(0.08f)
        }
        styleRemoteControls(root)
        grid.getChildAt(0)?.requestFocus()
    }

    private fun loadCmsPoster(url: String, target: ImageView) {
        if (!NetworkCompat.isUrlAllowed(url)) return
        target.tag = url
        io.execute {
            val bitmap = runCatching {
                val connection = java.net.URL(url).openConnection() as java.net.HttpURLConnection
                connection.instanceFollowRedirects = false
                connection.connectTimeout = 5_000
                connection.readTimeout = 7_000
                connection.setRequestProperty("User-Agent", "JIEGEX-VELA/0.1")
                if (connection.responseCode !in 200..299) null else connection.inputStream.use { input ->
                    BitmapFactory.decodeStream(input, null, BitmapFactory.Options().apply {
                        inSampleSize = deviceProfile.backgroundDecodeSampleSize
                        inPreferredConfig = android.graphics.Bitmap.Config.RGB_565
                    })
                }
            }.getOrNull()
            if (bitmap != null) runOnUiThread {
                if (target.tag == url) target.setImageBitmap(bitmap)
            }
        }
    }

    /** Two-column detail view with the live player surface reparented into a small preview window. */
    private fun showCmsDetailPage(source: VelaSource, item: CmsVodItem, lines: List<CmsEpisodeLine>) {
        val baseUrl = source.config.getString("url")
        val episodeGroups = CmsEpisodeRouteGrouper.group(lines).map { group ->
            group.copy(routes = group.routes.map { (lineName, episodeUrl) ->
                val resolved = runCatching { java.net.URL(java.net.URL(baseUrl), episodeUrl).toString() }.getOrDefault(episodeUrl)
                lineName to resolved
            })
        }
        if (episodeGroups.isEmpty()) {
            Toast.makeText(this, "影片没有可播放集数", Toast.LENGTH_LONG).show()
            return
        }
        cmsDetailDialog?.dismiss()
        val originalParent = videoContainer.parent as? ViewGroup ?: return
        val originalIndex = originalParent.indexOfChild(videoContainer)
        val originalParams = videoContainer.layoutParams
        originalParent.removeView(videoContainer)

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            setPadding(dp(18), dp(18), dp(18), dp(18))
            background = GradientDrawable(GradientDrawable.Orientation.TL_BR,
                intArrayOf(Color.rgb(248, 252, 251), Color.rgb(232, 242, 241)))
        }
        val left = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(12), dp(12), dp(12), dp(12))
            background = GradientDrawable().apply {
                cornerRadius = dp(16).toFloat()
                setColor(Color.argb(238, 250, 253, 252))
                setStroke(dp(1), Color.argb(130, 211, 184, 132))
            }
        }
        left.addView(label("正在播放预览", 15, Color.rgb(48, 70, 76)))
        val previewHolder = FrameLayout(this).apply {
            setBackgroundColor(Color.BLACK)
            addView(videoContainer, FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT))
        }
        left.addView(previewHolder, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, dp(250)))
        left.addView(label(item.name, 20, Color.rgb(35, 57, 63)).apply { setPadding(0, dp(12), 0, dp(5)) })
        left.addView(label("${item.year.takeIf { it > 0 }?.toString().orEmpty()}  ·  ${item.remarks}  ·  ${episodeGroups.size} 集",
            12, Color.rgb(112, 132, 136)))
        left.addView(Button(this).apply {
            text = "收起详情"
            isAllCaps = false
            setOnClickListener { cmsDetailDialog?.dismiss() }
        }, LinearLayout.LayoutParams.MATCH_PARENT, dp(46))
        root.addView(left, LinearLayout.LayoutParams(dp(470), LinearLayout.LayoutParams.MATCH_PARENT))

        val right = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(16), dp(8), dp(8), dp(8))
        }
        right.addView(label("选集播放 · ${episodeGroups.size} 集", 18, Color.rgb(35, 57, 63)).apply {
            setPadding(dp(4), dp(4), 0, dp(12))
        })
        val episodeList = ListView(this).apply {
            divider = null
            isFocusable = true
            isFocusableInTouchMode = true
            adapter = remoteListAdapter(episodeGroups.mapIndexed { index, group ->
                "${index + 1}. ${group.episodeName}    ·    ${group.routes.size} 条线路"
            })
        }
        cmsEpisodeListView = episodeList
        right.addView(episodeList, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f))
        root.addView(right, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.MATCH_PARENT, 1f))

        val dialog = Dialog(this)
        cmsDetailDialog = dialog
        dialog.setContentView(root)
        dialog.setOnDismissListener {
            cmsEpisodeListView = null
            if (videoContainer.parent is ViewGroup) (videoContainer.parent as ViewGroup).removeView(videoContainer)
            if (videoContainer.parent == null) {
                originalParent.addView(videoContainer, originalIndex.coerceAtMost(originalParent.childCount), originalParams)
            }
            cmsDetailDialog = null
        }
        dialog.show()
        dialog.window?.apply {
            setBackgroundDrawableResource(android.R.color.transparent)
            setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
            setDimAmount(0.2f)
        }
        episodeList.setOnItemClickListener { _, _, episodeIndex, _ ->
            val selectedEpisode = episodeGroups[episodeIndex]
            val episodeIdentity = VodSourceMatchPolicy.episodeIdentity(item.id, selectedEpisode.episodeName)
            activeVodEpisodeIdentityKey = episodeIdentity
            pendingVodRouteAssessments = selectedEpisode.routes.associate { (lineName, episodeUrl) ->
                val routeEpisodeCount = lines.firstOrNull { it.lineName == lineName }?.episodes?.size
                episodeUrl to VodSourceMatchPolicy.assess(
                    seriesIdentity = item.id,
                    routeSeriesIdentity = item.id,
                    episodeName = selectedEpisode.episodeName,
                    routeEpisodeName = selectedEpisode.episodeName,
                    expectedTotalEpisodes = episodeGroups.size,
                    routeTotalEpisodes = routeEpisodeCount
                )
            }
            routeMetadata = emptyList()
            routeInput.setText(selectedEpisode.routeInput)
            userAgentInput.setText("")
            refererInput.setText(source.config.optString("referer"))
            currentPlaybackTitle = item.name
            currentVodId = item.id
            currentPlaybackYear = item.year
            currentEpisodeUrls = episodeGroups.map { it.routeInput }
            currentEpisodeIndex = episodeIndex + 1
            currentSourceId = source.id
            livePlaybackSession = false
            liveGuard.isChecked = false
            episodeList.setSelection(episodeIndex)
            beginPlayback("${item.name} · ${selectedEpisode.episodeName}")
        }
        episodeList.setSelection(0)
        episodeList.requestFocus()
        styleRemoteControls(root)
    }

    private fun refreshSource(source: VelaSource) {
        Toast.makeText(this, "正在刷新：${source.name}", Toast.LENGTH_SHORT).show()
        io.execute {
            val outcome = runCatching {
                val sourceUrl = source.config.getString("url")
                if (source.kind == "M3U") {
                    val count = if (isDirectMediaUrl(sourceUrl)) 1 else LiveSourceParser.parse(SourceHttp.get(sourceUrl, sourceId = source.id), source.id).size
                    sourceManager.updateRefreshResult(source.id, "成功", count)
                    if (isDirectMediaUrl(sourceUrl)) "识别为单条直链：1 个频道" else "解析成功：$count 个频道"
                } else if (source.kind == "VOD_MANIFEST") {
                    val count = VodManifestParser.parse(SourceHttp.get(sourceUrl, sourceId = source.id)).size
                    sourceManager.updateRefreshResult(source.id, "成功", count)
                    "JSON目录读取成功：$count 个已验证可播接口"
                } else {
                    val body = SourceHttp.get(sourceUrl, sourceId = source.id)
                    val count = CmsJsonParser.categories(body).size
                    sourceManager.updateRefreshResult(source.id, "成功", count)
                    "解析成功：$count 个分类"
                }
            }
            if (outcome.isFailure) sourceManager.updateRefreshResult(source.id, "失败", error = outcome.exceptionOrNull()?.message ?: "未知错误")
            runOnUiThread {
                Toast.makeText(this, outcome.getOrElse { "刷新失败：${it.message}" }, Toast.LENGTH_LONG).show()
                sourceManagerDialog?.dismiss()
                showSourceManager()
            }
        }
    }

    private fun cancelPrimaryRecovery() {
        primaryRecoveryTask?.let(handler::removeCallbacks)
        primaryRecoveryTask = null
        primaryProbeToken += 1L
        primaryProbeInFlightToken = null
    }

    private fun schedulePrimaryRecovery(generation: Long) {
        if (generation != sessionGeneration || activeSessionId == null ||
            sessionVodEpisodeIdentityKey != null ||
            activeRouteIdentity?.role != RouteRole.BACKUP || primaryRouteIdentityKey.isNullOrBlank() ||
            manualRouteSelectedForSession ||
            !firstFrameRendered || primaryRecoveryTask != null ||
            primaryProbeInFlightToken != null
        ) return
        val task = Runnable {
            primaryRecoveryTask = null
            probePrimaryRoute(generation)
        }
        primaryRecoveryTask = task
        handler.postDelayed(task, PRIMARY_RECOVERY_PROBE_INTERVAL_MS)
    }

    private fun probePrimaryRoute(generation: Long) {
        if (generation != sessionGeneration || activeSessionId == null ||
            sessionVodEpisodeIdentityKey != null ||
            activeRouteIdentity?.role != RouteRole.BACKUP || primaryRouteIdentityKey.isNullOrBlank() ||
            manualRouteSelectedForSession ||
            !firstFrameRendered || primaryProbeInFlightToken != null
        ) return
        val primary = routeMetadata.firstOrNull { it.identityKey == primaryRouteIdentityKey } ?: return
        val current = routeMetadata.getOrNull(routeIndex) ?: return
        if (primary.identityKey == current.identityKey) return
        val probeToken = ++primaryProbeToken
        primaryProbeInFlightToken = probeToken
        io.execute {
            val recovered = runCatching {
                val request = Request.Builder().url(primary.url).get().header("Range", "bytes=0-1023").apply {
                    primary.userAgent?.takeIf { it.isNotBlank() }?.let { header("User-Agent", it) }
                    primary.referer?.takeIf { it.isNotBlank() }?.let { header("Referer", it) }
                    primary.authorization?.takeIf { it.isNotBlank() }?.let { header("Authorization", it) }
                }.build()
                val client = NetworkCompat.httpClient(primary.sourceId).newBuilder()
                    .connectTimeout(5, java.util.concurrent.TimeUnit.SECONDS)
                    .readTimeout(5, java.util.concurrent.TimeUnit.SECONDS)
                    .callTimeout(6, java.util.concurrent.TimeUnit.SECONDS)
                    .build()
                client.newCall(request).execute().use { response ->
                    val sample = response.body?.byteStream()?.use { input ->
                        val buffer = ByteArray(1024)
                        val count = input.read(buffer)
                        if (count > 0) buffer.copyOf(count) else byteArrayOf()
                    } ?: byteArrayOf()
                    PrimaryRouteProbePolicy.accepts(
                        response.code, response.header("Content-Type").orEmpty(), primary.url, sample
                    )
                }
            }.getOrDefault(false)
            handler.post {
                if (primaryProbeInFlightToken == probeToken) primaryProbeInFlightToken = null
                if (primaryProbeToken != probeToken || generation != sessionGeneration || activeSessionId == null ||
                    activeRouteIdentity?.role != RouteRole.BACKUP || manualRouteSelectedForSession ||
                    !firstFrameRendered
                ) return@post
                val now = System.currentTimeMillis()
                diagnostics.log(activeSessionId!!, "PRIMARY_ROUTE_PROBE", if (recovered) "range-probe=success" else "range-probe=failed")
                if (primaryRecoveryGate.onProbeResult(recovered, now)) {
                    cancelPrimaryRecovery()
                    routeIndex = routeMetadata.indexOfFirst { it.identityKey == primaryRouteIdentityKey }
                    if (routeIndex < 0) return@post
                    manualRouteSelectedForSession = false
                    diagnostics.log(activeSessionId!!, "PRIMARY_ROUTE_RECOVERED", "restoring canonical primary route")
                    if (usingMpvFallback) {
                        pendingResumePositionMs = mpvFallbackView?.currentPositionMs() ?: 0L
                        val primarySourceId = routeMetadata.getOrNull(routeIndex)?.sourceId ?: currentSourceId
                        stopMpvFallback()
                        if (NetworkCompat.isWebDavSource(primarySourceId)) {
                            startRoute(generation)
                        } else {
                            startMpvFallback(generation, "主源恢复，保持 libmpv 接管内核")
                        }
                    } else {
                        startRoute(generation)
                    }
                } else {
                    schedulePrimaryRecovery(generation)
                }
            }
        }
    }

    private fun activeRouteRoleLabel(): String = when (activeRouteIdentity?.role) {
        RouteRole.PRIMARY -> "主源"
        RouteRole.BACKUP -> "备用源"
        null -> "线路"
    }
    private fun cancelFirstFrameTimeout() {
        firstFrameTimeout?.let(handler::removeCallbacks)
        firstFrameTimeout = null
    }

    private fun updatePlaybackState(state: PlaybackUiState) {
        playbackStateLabel?.let { view -> view.text = state.label; view.visibility = View.VISIBLE }
        val transition = playbackStateTransitions.transitionTo(state) ?: return
        activeSessionId?.let { sessionId ->
            diagnostics.logStateTransition(
                sessionId = sessionId,
                previous = transition.previous,
                current = transition.current,
                routeRole = activeRouteIdentity?.role,
                engine = activeRouteIdentity?.engine,
                routeNumber = if (routeMetadata.isEmpty()) 0 else routeIndex + 1
            )
        }
    }

    private fun showPlaybackHint(message: String) {
        if (!::videoContainer.isInitialized || message.isBlank()) return
        playbackHintHideTask?.let(handler::removeCallbacks)
        playbackHintView?.let(videoContainer::removeView)
        val hint = TextView(this).apply {
            text = message
            textSize = 13f
            setTextColor(Color.WHITE)
            setPadding(dp(16), dp(9), dp(16), dp(9))
            isFocusable = false
            isFocusableInTouchMode = false
            isClickable = false
            background = GradientDrawable().apply {
                cornerRadius = dp(18).toFloat()
                setColor(Color.argb(205, 20, 31, 39))
                setStroke(dp(1), Color.argb(115, 224, 197, 153))
            }
            alpha = 0f
        }
        val params = FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT,
            Gravity.TOP or Gravity.CENTER_HORIZONTAL
        ).apply { topMargin = dp(24) }
        videoContainer.addView(hint, params)
        playbackHintView = hint
        hint.animate().alpha(1f).setDuration(160L).start()
        val hide = Runnable {
            if (playbackHintView === hint) {
                hint.animate().alpha(0f).setDuration(180L).withEndAction {
                    if (playbackHintView === hint) {
                        videoContainer.removeView(hint)
                        playbackHintView = null
                    }
                }.start()
            }
            playbackHintHideTask = null
        }
        playbackHintHideTask = hide
        handler.postDelayed(hide, 3_000L)
    }

    private fun updateStatus(message: String) {
        if (::status.isInitialized) status.text = message
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) window.decorView.post {
            if (currentFocus == null && focusCoordinator.modalDepth == 0) {
                val region = if (activeSessionId != null) "playback" else "main"
                val fallback = if (activeSessionId != null) videoContainer else (shellDock as? ViewGroup)?.getChildAt(0)
                focusCoordinator.restore(region, fallback)
            }
        }
    }

    override fun onKeyDown(keyCode: Int, event: KeyEvent?): Boolean {
        if (activeSessionId == null && focusCoordinator.modalDepth == 0 &&
            (currentFocus == null || currentFocus?.rootView === window.decorView) &&
            handleEngineeringUnlock(keyCode)) return true
        if (activeSessionId == null) revealDock()
        if (activeSessionId != null) {
            when (keyCode) {
                KeyEvent.KEYCODE_DPAD_DOWN, KeyEvent.KEYCODE_MENU, KeyEvent.KEYCODE_SETTINGS -> {
                    showPlaybackControls()
                    return true
                }
                KeyEvent.KEYCODE_DPAD_UP -> {
                    hidePlaybackControls()
                    return true
                }
            }
            if (videoContainer.isFocused) {
                when (keyCode) {
                    KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER -> {
                        if (livePlaybackSession) showLiveDrawer() else showPlaybackControls()
                        return true
                    }
                    KeyEvent.KEYCODE_DPAD_RIGHT -> {
                        if (routes.size > 1) {
                            queueRemoteRouteStep()
                            return true
                        }
                    }
                }
            }
        }
        if (keyCode == KeyEvent.KEYCODE_MENU || keyCode == KeyEvent.KEYCODE_SETTINGS) {
            if (activeSessionId != null) showPlaybackMenu() else showSourceManager()
            return true
        }
        if (keyCode == KeyEvent.KEYCODE_BACK) {
            if (liveDrawerDialog?.isShowing == true) {
                liveDrawerDialog?.dismiss()
                return true
            }
            if (activeSessionId != null || player != null) {
                stopPlayback("播放已停止 · 再按返回键退出")
                return true
            }
            finish()
            return true
        }
        return super.onKeyDown(keyCode, event)
    }

    override fun onPause() {
        // Android 5.0–6.0: release the decoder as soon as the Activity is paused.
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N &&
            (activeSessionId != null || player != null || mpvFallbackView != null)) {
            stopPlayback("旧版 Android 进入暂停态，播放器已安全释放")
        }
        super.onPause()
    }

    override fun onStop() {
        // Android 7.0+ follows the Media3 lifecycle guidance and releases at onStop.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopPlayback("应用进入后台，播放器已释放")
        }
        super.onStop()
    }

    override fun onDestroy() {
        stopQrSourceTransfer()
        stopPlayback("播放器已释放")
        handler.removeCallbacksAndMessages(null)
        oauthFuture?.cancel(true)
        oauthDialog?.dismiss()
        oauthDialog = null
        oauthExecutor.shutdownNow()
        io.shutdownNow()
        // Subtitle timeline adjustments create app-private cache files; remove them with the Activity.
        runCatching { java.io.File(cacheDir, "subtitles").deleteRecursively() }
        youtubePlayerWebView?.let { webView ->
            runCatching { webView.stopLoading(); webView.loadUrl("about:blank"); webView.destroy() }
        }
        youtubePlayerWebView = null
        super.onDestroy()
    }

    private fun enterFullscreenPlayback() {
        geekPanelVisible = false
        geekPanel?.visibility = View.GONE
        shellHeader?.visibility = View.GONE
        shellDock?.visibility = View.GONE

        rootContent?.setPadding(0, 0, 0, 0)
        homeScreen?.setPadding(0, 0, 0, 0)
        homeScreen?.let { screen ->
            for (index in 0 until screen.childCount) {
                val child = screen.getChildAt(index)
                child.visibility = if (child === videoContainer) View.VISIBLE else View.GONE
            }
        }
        videoContainer.setBackgroundColor(Color.TRANSPARENT)
        videoContainer.bringToFront()
        // Live video remains completely clean: no JIE/VELA overlay or watermark.
        videoContainer.layoutParams = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.MATCH_PARENT)
        window.decorView.systemUiVisibility = (View.SYSTEM_UI_FLAG_FULLSCREEN or
            View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY)
        hidePlaybackControls()
    }

    private fun showPlaybackControls() {
        liveDrawerDialog?.dismiss()
        val controls = playbackControls ?: return
        controls.visibility = View.VISIBLE
        controls.alpha = 1f
        if (!controls.hasFocus()) {
            val first = controls.getChildAt(0)
            if (first != null) first.requestFocus() else controls.requestFocus()
        }
        resetPlaybackControlsTimer()
    }

    private fun resetPlaybackControlsTimer() {
        controlsHideTask?.let(handler::removeCallbacks)
        if (playbackControls?.visibility != View.VISIBLE) return
        val task = Runnable { hidePlaybackControls() }
        controlsHideTask = task
        handler.postDelayed(task, 2_500L)
    }

    private fun hidePlaybackControls() {
        controlsHideTask?.let(handler::removeCallbacks)
        controlsHideTask = null
        playbackControls?.let { controls ->
            controls.animate().alpha(0f).setDuration(180L).withEndAction {
                controls.visibility = View.GONE
                controls.alpha = 1f
                videoContainer.requestFocus()
            }.start()
        }
    }

    private fun styleRemoteControls(root: View?) {
        if (root == null) return
        if (root is Button || root is CheckBox || root is ListView || (root.isFocusable && root.isClickable) || (root is TextView && root.isFocusable)) {
            root.isFocusable = true
            root.isFocusableInTouchMode = true
            root.setOnFocusChangeListener { view, focused ->
                if (focused && view.rootView === window.decorView) focusCoordinator.remember(view, if (activeSessionId != null) "playback" else "main")
                view.background = GradientDrawable(
                    if (focused) GradientDrawable.Orientation.TOP_BOTTOM else GradientDrawable.Orientation.LEFT_RIGHT,
                    if (focused) intArrayOf(Color.rgb(255, 248, 234), Color.rgb(244, 235, 216))
                    else intArrayOf(Color.rgb(245, 249, 248), Color.rgb(245, 249, 248))
                ).apply {
                    shape = GradientDrawable.RECTANGLE
                    cornerRadius = dp(9).toFloat()
                    setStroke(dp(if (focused) 3 else 1),
                        if (focused) Color.rgb(229, 195, 143) else Color.rgb(205, 219, 217))
                }
                view.animate().scaleX(if (focused) 1.04f else 1f).scaleY(if (focused) 1.04f else 1f)
                    .setDuration(140L).start()
                view.elevation = dp(if (focused) 12 else 1).toFloat()
                if (view is TextView) view.setTextColor(Color.rgb(48, 62, 66))
                if (focused && playbackControls?.visibility == View.VISIBLE) {
                    resetPlaybackControlsTimer()
                }
            }
            root.background = GradientDrawable().apply {
                shape = GradientDrawable.RECTANGLE
                cornerRadius = dp(9).toFloat()
                setColor(Color.rgb(245, 249, 248))
                setStroke(dp(1), Color.rgb(205, 219, 217))
            }
            root.isSelected = root.hasFocus()
            root.setOnKeyListener { view, keyCode, event ->
                if (event.action == KeyEvent.ACTION_DOWN) {
                    if (liveDrawerDialog?.isShowing == true) resetDrawerHideTimer()
                    if (playbackControls?.visibility == View.VISIBLE) resetPlaybackControlsTimer()
                }
                if (view is ListView && event.action == KeyEvent.ACTION_DOWN) {
                    val count = view.adapter?.count ?: 0
                    when (keyCode) {
                        KeyEvent.KEYCODE_DPAD_LEFT -> if (view === channelList) {
                            groupList.requestFocus()
                            if (groupList.selectedItemPosition < 0 && (groupList.adapter?.count ?: 0) > 0) groupList.setSelection(0)
                            true
                        } else false
                        KeyEvent.KEYCODE_DPAD_RIGHT -> if (view === groupList && count > 0) {
                            channelList.requestFocus()
                            if (channelList.selectedItemPosition < 0) channelList.setSelection(0)
                            true
                        } else false
                        KeyEvent.KEYCODE_DPAD_UP -> if (view === channelList) {
                            val position = view.selectedItemPosition
                            if (position > 0) {
                                view.setSelection(position - 1)
                            } else if (position == 0 && (groupList.adapter?.count ?: 0) > 0) {
                                groupList.requestFocus()
                            }
                            true
                        } else false
                        else -> false
                    }
                } else {
                    val confirmKey = keyCode == KeyEvent.KEYCODE_DPAD_CENTER ||
                        keyCode == KeyEvent.KEYCODE_ENTER || keyCode == KeyEvent.KEYCODE_NUMPAD_ENTER
                    if (!confirmKey || event.action != KeyEvent.ACTION_UP || event.repeatCount > 0) return@setOnKeyListener false
                    if (view is ListView) {
                        val position = view.selectedItemPosition
                        val adapter = view.adapter
                        if (position >= 0 && position < (adapter?.count ?: 0)) {
                            view.performItemClick(
                                view.getChildAt(position - view.firstVisiblePosition),
                                position,
                                adapter!!.getItemId(position)
                            )
                            true
                        } else false
                    } else view.performClick()
                }
            }
            if (root is ListView) {
                root.itemsCanFocus = false
                root.descendantFocusability = ViewGroup.FOCUS_BEFORE_DESCENDANTS
                root.setSelector(GradientDrawable(GradientDrawable.Orientation.TOP_BOTTOM,
                    intArrayOf(Color.rgb(35, 151, 245), Color.rgb(10, 91, 190))).apply {
                    cornerRadius = dp(8).toFloat()
                    setStroke(dp(3), Color.WHITE)
                })
                root.setDrawSelectorOnTop(false)
            }
        }
        if (root is ViewGroup) {
            for (index in 0 until root.childCount) styleRemoteControls(root.getChildAt(index))
        }
    }

    private fun remoteListAdapter(items: List<String>): ArrayAdapter<String> =
        object : ArrayAdapter<String>(this, android.R.layout.simple_list_item_1, items) {
            override fun getView(position: Int, convertView: View?, parent: ViewGroup): View {
                val row = (convertView as? TextView) ?: TextView(this@MainActivity)
                row.layoutParams = android.widget.AbsListView.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    dp(44)
                )
                row.setSingleLine(true)
                row.ellipsize = null
                row.gravity = Gravity.CENTER_VERTICAL
                row.textSize = 14f
                row.setText(getItem(position).orEmpty())
                row.setTextColor(Color.rgb(43, 68, 74))
                row.setPadding(dp(6), 0, dp(4), 0)
                row.isFocusable = false
                row.isFocusableInTouchMode = false
                row.isClickable = false
                row.background = GradientDrawable(
                    GradientDrawable.Orientation.LEFT_RIGHT,
                    intArrayOf(Color.rgb(250, 253, 252), Color.rgb(237, 245, 244))
                ).apply {
                    shape = GradientDrawable.RECTANGLE
                    cornerRadius = dp(7).toFloat()
                    setStroke(dp(1), Color.rgb(205, 221, 219))
                }
                return row
            }
        }

    private fun styleDialog(dialog: AlertDialog) {
        dialog.setOnShowListener { styleRemoteControls(dialog.window?.decorView) }
    }

    private fun label(text: String, size: Int, color: Int) = TextView(this).apply {
        this.text = text
        textSize = size.toFloat()
        setTextColor(color)
    }

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()

    companion object {
        private const val FIRST_FRAME_TIMEOUT_MS = 4_000L
        private const val PRIMARY_RECOVERY_PROBE_INTERVAL_MS = 60_000L
        private const val REQUEST_SUBTITLE = 4102
    }
}
