package com.jarvis.assistant;

import android.accessibilityservice.AccessibilityService;
import android.accessibilityservice.GestureDescription;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Path;
import android.graphics.Rect;
import android.media.AudioManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.text.TextUtils;
import android.util.DisplayMetrics;
import android.view.KeyEvent;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;

public class JarvisAccessibilityService extends AccessibilityService {
    private static JarvisAccessibilityService instance;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private volatile String activeWindowPackage = "";

    public static class PendingInAppTask {
        public String taskId;
        public String targetPackage;
        public String universalIntent;
        public String searchQuery;
        public String targetContact;
        public String messageText;
        public boolean autoPlay;
        public boolean autoSend;
        public long createdAt;
        public int stepStage; // 0 = waiting for app, 1 = search clicked, 2 = text typed, 3 = result selected/completed
        public boolean completed;
        public String verificationStatus;
        public JSONArray executedSteps = new JSONArray();
    }

    private static PendingInAppTask currentTask = null;
    private static String lastVerificationJson = "{}";

    public static boolean isServiceConnected() {
        return instance != null;
    }

    public static JarvisAccessibilityService getInstance() {
        return instance;
    }

    public static void queueInAppTask(
            String taskId,
            String targetPackage,
            String universalIntent,
            String searchQuery,
            String targetContact,
            String messageText,
            boolean autoPlay,
            boolean autoSend
    ) {
        PendingInAppTask task = new PendingInAppTask();
        task.taskId = taskId != null ? taskId : "task_" + System.currentTimeMillis();
        task.targetPackage = targetPackage != null ? targetPackage.trim() : "";
        task.universalIntent = universalIntent != null ? universalIntent.trim() : "OPEN_APP";
        task.searchQuery = searchQuery != null ? searchQuery.trim() : "";
        task.targetContact = targetContact != null ? targetContact.trim() : "";
        task.messageText = messageText != null ? messageText.trim() : "";
        task.autoPlay = autoPlay;
        task.autoSend = autoSend;
        task.createdAt = System.currentTimeMillis();
        task.stepStage = 0;
        task.completed = false;
        task.verificationStatus = "queued_in_accessibility_service";
        currentTask = task;
        updateVerificationSnapshot();
    }

    public static String getLastVerificationJson() {
        return lastVerificationJson;
    }

    public static String getLiveAccessibilityStatusJson() {
        JSONObject obj = new JSONObject();
        try {
            obj.put("serviceConnected", instance != null);
            obj.put("activePackage", instance != null ? instance.getSafeActivePackage() : "");
            obj.put("canPerformGestures", Build.VERSION.SDK_INT >= Build.VERSION_CODES.N);
            obj.put("lastVerification", new JSONObject(lastVerificationJson != null ? lastVerificationJson : "{}"));
        } catch (Exception ignored) {}
        return obj.toString();
    }

    public static String readVisibleScreenSnapshotJson() {
        JSONObject res = new JSONObject();
        try {
            if (instance == null) {
                res.put("success", false);
                res.put("requiresAccessibilityPermission", true);
                res.put("failureReason", "accessibility_disabled");
                res.put("details", "JARVIS Accessibility Service is not enabled.");
                return res.toString();
            }
            return instance.readScreenInternalJson();
        } catch (Exception e) {
            try {
                res.put("success", false);
                res.put("failureReason", e.getMessage());
            } catch (Exception ignored) {}
            return res.toString();
        }
    }

    public static String executeUiAutomationJson(Context ctx, String payloadJson) {
        JSONObject res = new JSONObject();
        try {
            JSONObject req = new JSONObject(payloadJson != null ? payloadJson : "{}");
            String command = req.optString("command", "").trim().toUpperCase(Locale.ROOT);
            String targetPkg = req.optString("packageName", "").trim();

            if (instance == null) {
                // Allow pure package & intent launch fallbacks even when optional Accessibility Service is OFF
                if ("OPEN_APP".equals(command) && ctx != null && !targetPkg.isEmpty()) {
                    boolean launched = launchPackageSafe(ctx, targetPkg);
                    res.put("success", launched);
                    res.put("activePackage", launched ? targetPkg : "");
                    res.put("verificationStatus", launched ? "verified_complete" : "failed");
                    res.put("requiresAccessibilityPermission", false);
                    res.put("details", launched ? "Launched " + targetPkg : "Failed to launch " + targetPkg);
                    return res.toString();
                }

                if ("YOUTUBE_CONTROL".equals(command) && ctx != null) {
                    String subAction = req.optString("subAction", "").trim().toLowerCase(Locale.ROOT);
                    String query = req.optString("query", "").trim();
                    String targetChannel = req.optString("targetChannel", "").trim();

                    if ("open".equals(subAction)) {
                        boolean launched = launchPackageSafe(ctx, "com.google.android.youtube")
                                || launchUriSafe(ctx, "https://www.youtube.com");
                        res.put("success", launched);
                        res.put("activePackage", launched ? "com.google.android.youtube" : "");
                        res.put("verificationStatus", launched ? "verified_complete" : "failed");
                        res.put("requiresAccessibilityPermission", false);
                        res.put("details", launched ? "YouTube open kar diya hai." : "YouTube open nahi ho paya.");
                        return res.toString();
                    }

                    if ("search".equals(subAction)
                            || "play_query".equals(subAction)
                            || ("open_channel".equals(subAction) && !targetChannel.isEmpty())) {
                        String term = !query.isEmpty() ? query : targetChannel;
                        if (!term.isEmpty()) {
                            String searchUrl = "https://www.youtube.com/results?search_query=" + android.net.Uri.encode(term);
                            boolean launched = launchUriSafe(ctx, searchUrl);
                            res.put("success", launched);
                            res.put("activePackage", launched ? "com.google.android.youtube" : "");
                            res.put("verificationStatus", launched ? "partial_opened_or_typed" : "failed");
                            res.put("requiresAccessibilityPermission", false);
                            res.put("details", launched
                                    ? "YouTube par \"" + term + "\" search results khol diye hain. Auto-play aur player controls (pause/fullscreen) ke liye optional Accessibility chahiye."
                                    : "YouTube search open nahi ho paya.");
                            return res.toString();
                        }
                    }

                    res.put("success", false);
                    res.put("requiresAccessibilityPermission", true);
                    res.put("verificationStatus", "accessibility_disabled");
                    res.put("failureReason", "accessibility_disabled");
                    res.put("details", "YouTube in-app player/screen control (" + subAction + ") unavailable hai kyunki optional Accessibility OFF hai. YouTube kholna aur search karna bina Accessibility ke bhi kaam karta hai.");
                    return res.toString();
                }

                if ("WHATSAPP_CONTROL".equals(command) && ctx != null) {
                    String subAction = req.optString("subAction", "").trim().toLowerCase(Locale.ROOT);
                    if ("open".equals(subAction)) {
                        boolean launched = launchPackageSafe(ctx, "com.whatsapp")
                                || launchPackageSafe(ctx, "com.whatsapp.w4b");
                        res.put("success", launched);
                        res.put("activePackage", launched ? "com.whatsapp" : "");
                        res.put("verificationStatus", launched ? "verified_complete" : "failed");
                        res.put("requiresAccessibilityPermission", false);
                        res.put("details", launched ? "WhatsApp open kar diya hai." : "WhatsApp device mein nahi mila.");
                        return res.toString();
                    }

                    res.put("success", false);
                    res.put("requiresAccessibilityPermission", true);
                    res.put("verificationStatus", "accessibility_disabled");
                    res.put("failureReason", "accessibility_disabled");
                    res.put("details", "WhatsApp screen reading aur automatic chat/draft control (" + subAction + ") optional Accessibility OFF hone par unavailable hai. WhatsApp app ya direct message link bina Accessibility ke bhi khulta hai.");
                    return res.toString();
                }

                res.put("success", false);
                res.put("requiresAccessibilityPermission", true);
                res.put("verificationStatus", "accessibility_disabled");
                res.put("failureReason", "accessibility_disabled");
                res.put("details", "Advanced screen control (" + (command.isEmpty() ? "UI_CONTROL" : command) + ") unavailable hai kyunki optional Accessibility Service OFF hai. Normal app launching, voice assistant, AI chat, calls aur reminders bina Accessibility ke chalte hain.");
                return res.toString();
            }

            return instance.executeCommandOnService(ctx, req);
        } catch (Exception e) {
            try {
                res.put("success", false);
                res.put("verificationStatus", "failed");
                res.put("failureReason", e.getMessage() != null ? e.getMessage() : "unknown_error");
                res.put("details", "Accessibility execution error: " + e.getMessage());
            } catch (Exception ignored) {}
            return res.toString();
        }
    }

    private static void updateVerificationSnapshot() {
        try {
            JSONObject obj = new JSONObject();
            obj.put("serviceConnected", instance != null);
            if (instance != null) {
                obj.put("activePackage", instance.getSafeActivePackage());
            }
            if (currentTask != null) {
                obj.put("taskId", currentTask.taskId);
                obj.put("targetPackage", currentTask.targetPackage);
                obj.put("universalIntent", currentTask.universalIntent);
                obj.put("searchQuery", currentTask.searchQuery);
                obj.put("stepStage", currentTask.stepStage);
                obj.put("completed", currentTask.completed);
                obj.put("verificationStatus", currentTask.verificationStatus);
                obj.put("executedSteps", currentTask.executedSteps);
            }
            lastVerificationJson = obj.toString();
        } catch (Exception ignored) {}
    }

    private static void saveActionVerificationSnapshot(String command, String pkg, boolean success, String status, JSONArray steps) {
        try {
            JSONObject obj = new JSONObject();
            obj.put("serviceConnected", instance != null);
            obj.put("command", command);
            obj.put("activePackage", pkg);
            obj.put("completed", success);
            obj.put("verificationStatus", status);
            obj.put("executedSteps", steps != null ? steps : new JSONArray());
            obj.put("timestamp", System.currentTimeMillis());
            lastVerificationJson = obj.toString();
        } catch (Exception ignored) {}
    }

    @Override
    protected void onServiceConnected() {
        super.onServiceConnected();
        instance = this;
        updateVerificationSnapshot();
    }

    private String getSafeActivePackage() {
        try {
            AccessibilityNodeInfo root = getRootInActiveWindow();
            if (root != null) {
                CharSequence pkg = root.getPackageName();
                String resolved = pkg != null ? pkg.toString() : "";
                root.recycle();
                if (!resolved.isEmpty()) {
                    activeWindowPackage = resolved;
                    return resolved;
                }
            }
        } catch (Exception ignored) {}
        return activeWindowPackage != null ? activeWindowPackage : "";
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
        if (event == null) return;
        CharSequence pkgCs = event.getPackageName();
        String activePkg = pkgCs != null ? pkgCs.toString() : "";
        if (!activePkg.isEmpty()) {
            activeWindowPackage = activePkg;
        }

        if (currentTask == null || currentTask.completed) {
            return;
        }
        if (System.currentTimeMillis() - currentTask.createdAt > 25000) {
            currentTask.completed = true;
            currentTask.verificationStatus = "timeout_partial_completion";
            updateVerificationSnapshot();
            return;
        }

        if (!TextUtils.isEmpty(currentTask.targetPackage)
                && !activePkg.equalsIgnoreCase(currentTask.targetPackage)) {
            return;
        }

        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return;

        try {
            executeTaskStageOnTree(root);
        } catch (Exception ignored) {
        } finally {
            try {
                root.recycle();
            } catch (Exception ignored) {}
        }
    }

    // ------------------------------------------------------------------------
    // Synchronous / Multi-step Immediate UI Automation Command Router
    // ------------------------------------------------------------------------

    private String executeCommandOnService(Context ctx, JSONObject req) {
        String command = req.optString("command", "").trim().toUpperCase(Locale.ROOT);
        JSONArray steps = new JSONArray();
        JSONObject result = new JSONObject();

        try {
            if ("YOUTUBE_CONTROL".equals(command)) {
                return handleYouTubeControl(ctx, req, steps);
            }
            if ("WHATSAPP_CONTROL".equals(command)) {
                return handleWhatsAppControl(ctx, req, steps);
            }
            if ("READ_SCREEN".equals(command)) {
                return readScreenInternalJson();
            }
            if ("GLOBAL_BACK".equals(command)) {
                boolean ok = performGlobalAction(GLOBAL_ACTION_BACK);
                steps.put(ok ? "Performed system Back action" : "Failed system Back action");
                return buildResult(result, ok, getSafeActivePackage(), steps,
                        ok ? "verified_complete" : "failed",
                        ok ? "" : "global_back_failed",
                        ok ? "Back button press ho gaya." : "Back action execute nahi ho paya.");
            }
            if ("GLOBAL_HOME".equals(command)) {
                boolean ok = performGlobalAction(GLOBAL_ACTION_HOME);
                steps.put(ok ? "Navigated to Android Home screen" : "Failed Home navigation");
                return buildResult(result, ok, getSafeActivePackage(), steps,
                        ok ? "verified_complete" : "failed",
                        ok ? "" : "global_home_failed",
                        ok ? "Home screen par aa gaye hain." : "Home screen action fail hua.");
            }
            if ("RECENTS".equals(command)) {
                boolean ok = performGlobalAction(GLOBAL_ACTION_RECENTS);
                steps.put("Opened recent apps overview");
                return buildResult(result, ok, getSafeActivePackage(), steps,
                        ok ? "verified_complete" : "failed",
                        ok ? "" : "recents_failed",
                        ok ? "Recent apps khol diya hai." : "Recent apps nahi khul paya.");
            }
            if ("SCROLL".equals(command)) {
                String dir = req.optString("direction", "down").toLowerCase(Locale.ROOT);
                boolean ok = performScrollDirection(dir);
                steps.put((ok ? "Scrolled " : "Attempted scroll ") + dir);
                return buildResult(result, ok, getSafeActivePackage(), steps,
                        ok ? "verified_complete" : "failed",
                        ok ? "" : "scroll_failed",
                        ok ? ("Screen " + dir + " scroll kar di hai.") : "Is screen par scroll nahi ho paya.");
            }
            if ("CLICK_TEXT".equals(command)) {
                String targetText = req.optString("targetText", req.optString("text", "")).trim();
                if (targetText.isEmpty()) {
                    return buildResult(result, false, getSafeActivePackage(), steps,
                            "failed", "missing_target_text", "Click karne ke liye button ya element ka naam nahi mila.");
                }
                AccessibilityNodeInfo root = getRootInActiveWindow();
                if (root == null) {
                    return buildResult(result, false, getSafeActivePackage(), steps,
                            "failed", "no_active_window", "Active screen read nahi ho pa rahi hai.");
                }
                try {
                    AccessibilityNodeInfo match = findNodeByTextOrDescContains(root, targetText, false);
                    if (match != null && clickNodeOrParent(match)) {
                        steps.put("Clicked element matching '" + targetText + "'");
                        return buildResult(result, true, getSafeActivePackage(), steps,
                                "verified_complete", "", "'" + targetText + "' par click kar diya.");
                    }
                    // Recover from unexpected overlay popup once, then retry
                    if (dismissUnexpectedPopupInternal(root, steps)) {
                        AccessibilityNodeInfo retryRoot = getRootInActiveWindow();
                        if (retryRoot != null) {
                            try {
                                AccessibilityNodeInfo retryMatch = findNodeByTextOrDescContains(retryRoot, targetText, false);
                                if (retryMatch != null && clickNodeOrParent(retryMatch)) {
                                    steps.put("Dismissed popup and clicked '" + targetText + "'");
                                    return buildResult(result, true, getSafeActivePackage(), steps,
                                            "verified_complete", "", "Popup hata kar '" + targetText + "' click kar diya.");
                                }
                            } finally {
                                try { retryRoot.recycle(); } catch (Exception ignored) {}
                            }
                        }
                    }
                    return buildResult(result, false, getSafeActivePackage(), steps,
                            "element_not_found", "element_not_found",
                            "Screen par '" + targetText + "' button ya option nahi mila.");
                } finally {
                    try { root.recycle(); } catch (Exception ignored) {}
                }
            }
            if ("ENTER_TEXT".equals(command)) {
                String textToType = req.optString("text", "").trim();
                AccessibilityNodeInfo root = getRootInActiveWindow();
                if (root == null) {
                    return buildResult(result, false, getSafeActivePackage(), steps,
                            "failed", "no_active_window", "Active screen read nahi ho rahi hai.");
                }
                try {
                    AccessibilityNodeInfo edit = findFirstEditTextNode(root);
                    if (edit != null && setTextOnNode(edit, textToType)) {
                        steps.put("Entered text into focused/visible input field");
                        return buildResult(result, true, getSafeActivePackage(), steps,
                                "verified_complete", "", "Text input field mein likh diya gaya hai.");
                    }
                    return buildResult(result, false, getSafeActivePackage(), steps,
                            "input_not_found", "input_not_found", "Is screen par koi likhne wala input box nahi mila.");
                } finally {
                    try { root.recycle(); } catch (Exception ignored) {}
                }
            }
            if ("DISMISS_UNEXPECTED_POPUP".equals(command)) {
                AccessibilityNodeInfo root = getRootInActiveWindow();
                if (root == null) {
                    return buildResult(result, false, getSafeActivePackage(), steps,
                            "failed", "no_active_window", "Active screen read nahi ho rahi hai.");
                }
                try {
                    boolean dismissed = dismissUnexpectedPopupInternal(root, steps);
                    return buildResult(result, dismissed, getSafeActivePackage(), steps,
                            dismissed ? "verified_complete" : "not_found",
                            dismissed ? "" : "no_popup_found",
                            dismissed ? "Popup ya ad dismiss kar diya gaya." : "Screen par koi close/skip popup nahi mila.");
                } finally {
                    try { root.recycle(); } catch (Exception ignored) {}
                }
            }
            if ("OPEN_APP".equals(command)) {
                String pkg = req.optString("packageName", "").trim();
                if (pkg.isEmpty()) {
                    return buildResult(result, false, getSafeActivePackage(), steps,
                            "failed", "missing_package", "Open karne ke liye app package nahi mila.");
                }
                boolean launched = launchPackageSafe(ctx != null ? ctx : this, pkg);
                steps.put(launched ? ("Launched " + pkg) : ("Could not launch " + pkg));
                return buildResult(result, launched, launched ? pkg : getSafeActivePackage(), steps,
                        launched ? "verified_complete" : "failed",
                        launched ? "" : "launch_failed",
                        launched ? ("App khol diya gaya hai.") : ("App open nahi ho paya."));
            }

            return buildResult(result, false, getSafeActivePackage(), steps,
                    "unsupported_command", "unsupported_command", "Unsupported automation command: " + command);
        } catch (Exception e) {
            return buildResult(result, false, getSafeActivePackage(), steps,
                    "failed", "exception", "Automation failed: " + e.getMessage());
        }
    }

    private String readScreenInternalJson() {
        JSONObject res = new JSONObject();
        try {
            AccessibilityNodeInfo root = getRootInActiveWindow();
            if (root == null) {
                res.put("success", false);
                res.put("activePackage", getSafeActivePackage());
                res.put("failureReason", "no_active_window");
                res.put("details", "Abhi screen content access nahi ho pa raha.");
                return res.toString();
            }
            try {
                String pkg = root.getPackageName() != null ? root.getPackageName().toString() : getSafeActivePackage();
                Set<String> collected = new LinkedHashSet<>();
                collectReadableTexts(root, collected, 26, 0);
                JSONArray lines = new JSONArray();
                StringBuilder summary = new StringBuilder();
                for (String s : collected) {
                    lines.put(s);
                    if (summary.length() < 900) {
                        if (summary.length() > 0) summary.append(" | ");
                        summary.append(s);
                    }
                }
                res.put("success", !collected.isEmpty());
                res.put("activePackage", pkg);
                res.put("lines", lines);
                res.put("visibleText", summary.toString());
                res.put("verificationStatus", !collected.isEmpty() ? "verified_complete" : "empty_screen");
                res.put("details", !collected.isEmpty()
                        ? summary.toString()
                        : "Screen par readable text nahi mila.");
                saveActionVerificationSnapshot("READ_SCREEN", pkg, !collected.isEmpty(),
                        !collected.isEmpty() ? "verified_complete" : "empty_screen", lines);
            } finally {
                try { root.recycle(); } catch (Exception ignored) {}
            }
        } catch (Exception e) {
            try {
                res.put("success", false);
                res.put("failureReason", e.getMessage());
            } catch (Exception ignored) {}
        }
        return res.toString();
    }

    // ------------------------------------------------------------------------
    // Real YouTube Voice Control
    // ------------------------------------------------------------------------

    private String handleYouTubeControl(Context ctx, JSONObject req, JSONArray steps) {
        String subAction = req.optString("subAction", "open").trim().toLowerCase(Locale.ROOT);
        String query = req.optString("query", "").trim();
        String targetChannel = req.optString("targetChannel", "").trim();
        int seekSeconds = req.optInt("seekSeconds", 30);

        Context safeCtx = ctx != null ? ctx : this;
        String ytPkg = resolveInstalledYouTubePackage(safeCtx);
        JSONObject result = new JSONObject();

        if (ytPkg.isEmpty()) {
            return buildResult(result, false, getSafeActivePackage(), steps,
                    "not_installed", "youtube_not_installed",
                    "Phone mein YouTube app install nahi mili.");
        }

        if ("close".equals(subAction)) {
            boolean homeOk = performGlobalAction(GLOBAL_ACTION_HOME);
            steps.put("Closed YouTube foreground view via Home navigation");
            return buildResult(result, homeOk, getSafeActivePackage(), steps,
                    homeOk ? "verified_complete" : "failed",
                    homeOk ? "" : "close_failed",
                    homeOk ? "YouTube band kar diya gaya hai." : "YouTube band karne mein samasya aayi.");
        }

        if ("open".equals(subAction)) {
            boolean launched = launchPackageSafe(safeCtx, ytPkg);
            steps.put("Launched YouTube app (" + ytPkg + ")");
            return buildResult(result, launched, ytPkg, steps,
                    launched ? "verified_complete" : "failed",
                    launched ? "" : "launch_failed",
                    launched ? "YouTube khol diya hai." : "YouTube khul nahi paya.");
        }

        if (("search".equals(subAction) || "play_query".equals(subAction)) && !query.isEmpty()) {
            boolean wantPlayFirst = "play_query".equals(subAction);
            String curPkg = getSafeActivePackage();
            if (!isYouTubePackage(curPkg)) {
                launchPackageSafe(safeCtx, ytPkg);
                sleepQuietly(850);
            }
            boolean searched = performYouTubeInAppSearch(query, steps);
            if (!searched) {
                try {
                    Intent searchIntent = new Intent(Intent.ACTION_SEARCH);
                    searchIntent.setPackage(ytPkg);
                    searchIntent.putExtra("query", query);
                    searchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    safeCtx.startActivity(searchIntent);
                    steps.put("Dispatched native YouTube ACTION_SEARCH for '" + query + "'");
                    searched = true;
                } catch (Exception ignored) {}
            }
            if (wantPlayFirst && searched) {
                sleepQuietly(1250);
                AccessibilityNodeInfo listRoot = getRootInActiveWindow();
                boolean clickedVideo = false;
                if (listRoot != null) {
                    try {
                        AccessibilityNodeInfo firstVideo = findFirstPlayableYouTubeVideoNode(listRoot);
                        if (firstVideo != null && clickNodeOrParent(firstVideo)) {
                            clickedVideo = true;
                            steps.put("Tapped first non-ad YouTube video result for '" + query + "'");
                        }
                    } finally {
                        try { listRoot.recycle(); } catch (Exception ignored) {}
                    }
                }
                return buildResult(result, true, ytPkg, steps,
                        clickedVideo ? "verified_complete" : "partial_opened_or_typed",
                        clickedVideo ? "" : "results_opened_tap_video",
                        clickedVideo
                                ? ("YouTube par '" + query + "' play kar raha hoon.")
                                : ("YouTube par '" + query + "' ke search results khol diye hain."));
            }
            return buildResult(result, searched, ytPkg, steps,
                    searched ? "verified_complete" : "failed",
                    searched ? "" : "youtube_search_failed",
                    searched ? ("YouTube par '" + query + "' search kar diya hai.") : "YouTube search open nahi ho paya.");
        }

        if ("pause".equals(subAction) || "play".equals(subAction)) {
            if (!isYouTubePackage(getSafeActivePackage())) {
                return buildResult(result, false, getSafeActivePackage(), steps,
                        "wrong_app", "youtube_not_active",
                        "Abhi YouTube screen par active nahi hai. Pehle YouTube kholne ke liye kahein.");
            }
            boolean wantPause = "pause".equals(subAction);
            boolean toggled = triggerYouTubePlayPause(wantPause, steps);
            return buildResult(result, toggled, ytPkg, steps,
                    toggled ? "verified_complete" : "failed",
                    toggled ? "" : "player_control_not_found",
                    toggled
                            ? (wantPause ? "Video pause kar diya hai." : "Video play kar diya hai.")
                            : "Video player controls screen par nahi mile.");
        }

        if ("fullscreen".equals(subAction)) {
            if (!isYouTubePackage(getSafeActivePackage())) {
                return buildResult(result, false, getSafeActivePackage(), steps,
                        "wrong_app", "youtube_not_active",
                        "Abhi YouTube player screen par active nahi hai.");
            }
            boolean ok = triggerYouTubeFullscreen(steps);
            return buildResult(result, ok, ytPkg, steps,
                    ok ? "verified_complete" : "failed",
                    ok ? "" : "fullscreen_button_not_found",
                    ok ? "Video full screen mode toggle kar diya." : "Full screen button screen par nahi mila.");
        }

        if ("seek_forward".equals(subAction) || "seek_backward".equals(subAction)) {
            if (!isYouTubePackage(getSafeActivePackage())) {
                return buildResult(result, false, getSafeActivePackage(), steps,
                        "wrong_app", "youtube_not_active",
                        "Video aage ya pichhe karne ke liye YouTube player screen par hona zaroori hai.");
            }
            boolean forward = "seek_forward".equals(subAction);
            int clampedSec = Math.max(10, Math.min(120, seekSeconds > 0 ? seekSeconds : (forward ? 30 : 10)));
            boolean ok = triggerYouTubeSeek(forward, clampedSec, steps);
            return buildResult(result, ok, ytPkg, steps,
                    ok ? "verified_complete" : "failed",
                    ok ? "" : "seek_gesture_failed",
                    ok
                            ? ("Video " + clampedSec + " second " + (forward ? "aage" : "pichhe") + " kar diya.")
                            : "Video seek action execute nahi ho paya.");
        }

        if ("open_comments".equals(subAction)) {
            if (!isYouTubePackage(getSafeActivePackage())) {
                return buildResult(result, false, getSafeActivePackage(), steps,
                        "wrong_app", "youtube_not_active",
                        "Comments kholne ke liye pehle YouTube par video chalao.");
            }
            boolean ok = openYouTubeComments(steps);
            return buildResult(result, ok, ytPkg, steps,
                    ok ? "verified_complete" : "failed",
                    ok ? "" : "comments_not_found",
                    ok ? "Comments section khol diya hai." : "Is video screen par Comments section nahi mila.");
        }

        if ("open_channel".equals(subAction)) {
            if (!isYouTubePackage(getSafeActivePackage())) {
                launchPackageSafe(safeCtx, ytPkg);
                sleepQuietly(850);
            }
            if (targetChannel.isEmpty()) {
                boolean ok = clickCurrentVideoChannel(steps);
                return buildResult(result, ok, ytPkg, steps,
                        ok ? "verified_complete" : "failed",
                        ok ? "" : "channel_link_not_found",
                        ok ? "Is video ka channel khol diya hai." : "Screen par channel ka naam nahi mila.");
            }
            boolean ok = searchAndOpenYouTubeChannel(targetChannel, false, steps);
            return buildResult(result, ok, ytPkg, steps,
                    ok ? "executing_or_complete" : "failed",
                    ok ? "" : "channel_search_failed",
                    ok
                            ? (targetChannel + " ka channel search karke khol raha hoon.")
                            : (targetChannel + " channel nahi khul paya."));
        }

        if ("play_latest_video".equals(subAction)) {
            if (!isYouTubePackage(getSafeActivePackage())) {
                launchPackageSafe(safeCtx, ytPkg);
                sleepQuietly(850);
            }
            if (!targetChannel.isEmpty()) {
                boolean ok = searchAndOpenYouTubeChannel(targetChannel, true, steps);
                return buildResult(result, ok, ytPkg, steps,
                        ok ? "executing_steps" : "failed",
                        ok ? "" : "latest_video_failed",
                        ok
                                ? (targetChannel + " ki latest video chala raha hoon.")
                                : (targetChannel + " ki latest video nahi mil payi."));
            }
            boolean ok = openLatestVideoOnCurrentChannel(steps);
            return buildResult(result, ok, ytPkg, steps,
                    ok ? "executing_steps" : "failed",
                    ok ? "" : "latest_video_not_found",
                    ok ? "Is channel ki latest video chala raha hoon." : "Channel page par latest video reliably identify nahi hui.");
        }

        return buildResult(result, false, getSafeActivePackage(), steps,
                "unsupported_subaction", "unsupported_subaction",
                "Unknown YouTube control: " + subAction);
    }

    private boolean performYouTubeInAppSearch(String query, JSONArray steps) {
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return false;
        try {
            dismissUnexpectedPopupInternal(root, steps);
            AccessibilityNodeInfo edit = findFirstEditTextNode(root);
            if (edit == null) {
                AccessibilityNodeInfo searchBtn = findNodeByKeywords(root, new String[]{
                        "search", "menu_search", "search_button", "खोजें"
                });
                if (searchBtn != null && clickNodeOrParent(searchBtn)) {
                    steps.put("Clicked YouTube Search button");
                    sleepQuietly(420);
                }
            } else {
                try { edit.recycle(); } catch (Exception ignored) {}
            }
        } finally {
            try { root.recycle(); } catch (Exception ignored) {}
        }

        AccessibilityNodeInfo searchRoot = getRootInActiveWindow();
        if (searchRoot == null) return false;
        try {
            AccessibilityNodeInfo searchEdit = findFirstEditTextNode(searchRoot);
            if (searchEdit != null && setTextOnNode(searchEdit, query)) {
                steps.put("Typed '" + query + "' into YouTube search box");
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    searchEdit.performAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_IME_ENTER.getId());
                }
                sleepQuietly(350);
                // Fallback submit via suggestion list or keyboard enter area
                AccessibilityNodeInfo afterRoot = getRootInActiveWindow();
                if (afterRoot != null) {
                    try {
                        AccessibilityNodeInfo firstSuggestion = findFirstNonEditSuggestionMatching(afterRoot, query);
                        if (firstSuggestion != null && clickNodeOrParent(firstSuggestion)) {
                            steps.put("Selected matching YouTube search query suggestion");
                        }
                    } finally {
                        try { afterRoot.recycle(); } catch (Exception ignored) {}
                    }
                }
                return true;
            }
        } finally {
            try { searchRoot.recycle(); } catch (Exception ignored) {}
        }
        return false;
    }

    private boolean triggerYouTubePlayPause(boolean wantPause, JSONArray steps) {
        String[] targetKeywords = wantPause
                ? new String[]{"pause video", "pause", "वीडियो रोकें", "रोकें"}
                : new String[]{"play video", "play", "वीडियो चलाएं", "चलाएं"};

        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root != null) {
            try {
                AccessibilityNodeInfo btn = findNodeByKeywords(root, targetKeywords);
                if (btn != null && clickNodeOrParent(btn)) {
                    steps.put("Clicked YouTube " + (wantPause ? "Pause" : "Play") + " button");
                    return true;
                }
            } finally {
                try { root.recycle(); } catch (Exception ignored) {}
            }
        }

        // Tap video player bounds to reveal hidden overlay controls, then click button
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            DisplayMetrics dm = getResources().getDisplayMetrics();
            performTapGestureSync(dm.widthPixels * 0.50f, dm.heightPixels * 0.20f);
            sleepQuietly(320);

            AccessibilityNodeInfo revealed = getRootInActiveWindow();
            if (revealed != null) {
                try {
                    AccessibilityNodeInfo btn = findNodeByKeywords(revealed, targetKeywords);
                    if (btn != null && clickNodeOrParent(btn)) {
                        steps.put("Revealed player controls and clicked " + (wantPause ? "Pause" : "Play"));
                        return true;
                    }
                    AccessibilityNodeInfo toggleBtn = findNodeByKeywords(revealed, new String[]{
                            "player_control_play_pause_replay_button"
                    });
                    if (toggleBtn != null) {
                        String desc = toggleBtn.getContentDescription() != null
                                ? toggleBtn.getContentDescription().toString().toLowerCase(Locale.ROOT)
                                : "";
                        boolean alreadyMatchesState = (wantPause && desc.contains("play")) || (!wantPause && desc.contains("pause"));
                        if (!alreadyMatchesState && clickNodeOrParent(toggleBtn)) {
                            steps.put("Clicked YouTube player toggle button");
                            return true;
                        }
                        if (alreadyMatchesState) {
                            steps.put("Video already in requested state");
                            return true;
                        }
                    }
                } finally {
                    try { revealed.recycle(); } catch (Exception ignored) {}
                }
            }
        }

        // MediaKeyEvent fallback
        try {
            AudioManager am = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
            if (am != null) {
                int keyCode = wantPause ? KeyEvent.KEYCODE_MEDIA_PAUSE : KeyEvent.KEYCODE_MEDIA_PLAY;
                long now = SystemClock.uptimeMillis();
                am.dispatchMediaKeyEvent(new KeyEvent(now, now, KeyEvent.ACTION_DOWN, keyCode, 0));
                am.dispatchMediaKeyEvent(new KeyEvent(now, now, KeyEvent.ACTION_UP, keyCode, 0));
                steps.put("Dispatched AudioManager MediaKeyEvent " + (wantPause ? "PAUSE" : "PLAY"));
                return true;
            }
        } catch (Exception ignored) {}
        return false;
    }

    private boolean triggerYouTubeFullscreen(JSONArray steps) {
        String[] fsKeywords = new String[]{
                "enter fullscreen", "exit fullscreen", "fullscreen", "full screen", "fullscreen_button", "फ़ुल स्क्रीन"
        };
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root != null) {
            try {
                AccessibilityNodeInfo btn = findNodeByKeywords(root, fsKeywords);
                if (btn != null && clickNodeOrParent(btn)) {
                    steps.put("Clicked YouTube Fullscreen button");
                    return true;
                }
            } finally {
                try { root.recycle(); } catch (Exception ignored) {}
            }
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            DisplayMetrics dm = getResources().getDisplayMetrics();
            performTapGestureSync(dm.widthPixels * 0.50f, dm.heightPixels * 0.20f);
            sleepQuietly(320);

            AccessibilityNodeInfo revealed = getRootInActiveWindow();
            if (revealed != null) {
                try {
                    AccessibilityNodeInfo btn = findNodeByKeywords(revealed, fsKeywords);
                    if (btn != null && clickNodeOrParent(btn)) {
                        steps.put("Revealed player controls and toggled Fullscreen");
                        return true;
                    }
                } finally {
                    try { revealed.recycle(); } catch (Exception ignored) {}
                }
            }
        }
        return false;
    }

    private boolean triggerYouTubeSeek(boolean forward, int seconds, JSONArray steps) {
        // First look for explicit accessible seek controls if visible
        String[] seekKeywords = forward
                ? new String[]{"fast forward", "seek forward", "10 seconds forward", "forward 10"}
                : new String[]{"rewind", "seek backward", "10 seconds back", "rewind 10"};

        AccessibilityNodeInfo root = getRootInActiveWindow();
        int tapCount = Math.max(2, Math.min(8, (int) Math.round(seconds / 10.0) + 1));
        if (root != null) {
            try {
                AccessibilityNodeInfo btn = findNodeByKeywords(root, seekKeywords);
                if (btn != null) {
                    int clicks = Math.max(1, Math.min(6, (int) Math.round(seconds / 10.0)));
                    for (int i = 0; i < clicks; i++) {
                        clickNodeOrParent(btn);
                        sleepQuietly(120);
                    }
                    steps.put("Clicked YouTube seek button " + clicks + "x (" + (forward ? "+" : "-") + seconds + "s)");
                    return true;
                }
            } finally {
                try { root.recycle(); } catch (Exception ignored) {}
            }
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            DisplayMetrics dm = getResources().getDisplayMetrics();
            float x = forward ? dm.widthPixels * 0.80f : dm.widthPixels * 0.20f;
            float y = dm.heightPixels * 0.20f;
            for (int i = 0; i < tapCount; i++) {
                performTapGestureSync(x, y);
                sleepQuietly(110);
            }
            steps.put("Performed " + tapCount + " rapid player edge taps for " + (forward ? "+" : "-") + seconds + "s");
            return true;
        }
        return false;
    }

    private boolean openYouTubeComments(JSONArray steps) {
        String[] commentKeywords = new String[]{
                "comments", "comment", "add a comment", "टिप्पणियाँ", "कमेंट्स"
        };
        for (int attempt = 0; attempt < 2; attempt++) {
            AccessibilityNodeInfo root = getRootInActiveWindow();
            if (root != null) {
                try {
                    AccessibilityNodeInfo commentsNode = findNodeByKeywords(root, commentKeywords);
                    if (commentsNode != null && clickNodeOrParent(commentsNode)) {
                        steps.put("Clicked YouTube Comments section");
                        return true;
                    }
                } finally {
                    try { root.recycle(); } catch (Exception ignored) {}
                }
            }
            if (attempt == 0) {
                performScrollDirection("down");
                sleepQuietly(350);
            }
        }
        return false;
    }

    private boolean clickCurrentVideoChannel(JSONArray steps) {
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return false;
        try {
            AccessibilityNodeInfo channelNode = findNodeByKeywords(root, new String[]{
                    "channel_name", "owner_avatar", "go to channel"
            });
            if (channelNode != null && clickNodeOrParent(channelNode)) {
                steps.put("Clicked current video channel header");
                return true;
            }
            // Fallback: find node near "Subscribe" button
            AccessibilityNodeInfo subNode = findNodeByKeywords(root, new String[]{"subscribe"});
            if (subNode != null) {
                AccessibilityNodeInfo parent = subNode.getParent();
                if (parent != null) {
                    int count = parent.getChildCount();
                    for (int i = 0; i < count; i++) {
                        AccessibilityNodeInfo sibling = parent.getChild(i);
                        if (sibling == null) continue;
                        String t = sibling.getText() != null ? sibling.getText().toString() : "";
                        String d = sibling.getContentDescription() != null ? sibling.getContentDescription().toString() : "";
                        if ((!t.isEmpty() || !d.isEmpty())
                                && !t.toLowerCase(Locale.ROOT).contains("subscribe")
                                && clickNodeOrParent(sibling)) {
                            steps.put("Clicked channel row next to Subscribe");
                            try { sibling.recycle(); } catch (Exception ignored) {}
                            return true;
                        }
                        try { sibling.recycle(); } catch (Exception ignored) {}
                    }
                }
            }
        } finally {
            try { root.recycle(); } catch (Exception ignored) {}
        }
        return false;
    }

    private boolean searchAndOpenYouTubeChannel(String channelName, boolean thenPlayLatest, JSONArray steps) {
        boolean searched = performYouTubeInAppSearch(channelName, steps);
        if (!searched) return false;

        handler.postDelayed(() -> {
            try {
                AccessibilityNodeInfo root = getRootInActiveWindow();
                if (root == null) return;
                boolean openedChannel = false;
                try {
                    AccessibilityNodeInfo channelsChip = findNodeByKeywords(root, new String[]{"channels"});
                    if (channelsChip != null) {
                        clickNodeOrParent(channelsChip);
                        sleepQuietly(550);
                    }
                } finally {
                    try { root.recycle(); } catch (Exception ignored) {}
                }

                AccessibilityNodeInfo chRoot = getRootInActiveWindow();
                if (chRoot != null) {
                    try {
                        AccessibilityNodeInfo match = findChannelRowMatching(chRoot, channelName);
                        if (match != null && clickNodeOrParent(match)) {
                            openedChannel = true;
                            steps.put("Opened YouTube channel '" + channelName + "'");
                        }
                    } finally {
                        try { chRoot.recycle(); } catch (Exception ignored) {}
                    }
                }

                if (openedChannel && thenPlayLatest) {
                    handler.postDelayed(() -> {
                        JSONArray followSteps = new JSONArray();
                        boolean ok = openLatestVideoOnCurrentChannel(followSteps);
                        saveActionVerificationSnapshot("YOUTUBE_PLAY_LATEST", getSafeActivePackage(), ok,
                                ok ? "verified_complete" : "partial_channel_opened", followSteps);
                    }, 1100);
                } else {
                    saveActionVerificationSnapshot("YOUTUBE_OPEN_CHANNEL", getSafeActivePackage(), openedChannel,
                            openedChannel ? "verified_complete" : "channel_row_not_found", steps);
                }
            } catch (Exception ignored) {}
        }, 1200);
        return true;
    }

    private boolean openLatestVideoOnCurrentChannel(JSONArray steps) {
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root != null) {
            try {
                AccessibilityNodeInfo videosTab = findNodeByKeywords(root, new String[]{"videos"});
                if (videosTab != null && clickNodeOrParent(videosTab)) {
                    steps.put("Switched to channel Videos tab");
                    sleepQuietly(750);
                }
            } finally {
                try { root.recycle(); } catch (Exception ignored) {}
            }
        }

        AccessibilityNodeInfo latestRoot = getRootInActiveWindow();
        if (latestRoot == null) return false;
        try {
            AccessibilityNodeInfo latestChip = findNodeByKeywords(latestRoot, new String[]{"latest"});
            if (latestChip != null && clickNodeOrParent(latestChip)) {
                steps.put("Selected Latest filter");
                sleepQuietly(550);
            }
        } finally {
            try { latestRoot.recycle(); } catch (Exception ignored) {}
        }

        AccessibilityNodeInfo listRoot = getRootInActiveWindow();
        if (listRoot == null) return false;
        try {
            AccessibilityNodeInfo firstVideo = findFirstPlayableYouTubeVideoNode(listRoot);
            if (firstVideo != null && clickNodeOrParent(firstVideo)) {
                steps.put("Clicked latest regular video on channel");
                return true;
            }
        } finally {
            try { listRoot.recycle(); } catch (Exception ignored) {}
        }
        return false;
    }

    // ------------------------------------------------------------------------
    // Real WhatsApp Control with Strict Explicit Send Confirmation
    // ------------------------------------------------------------------------

    private String handleWhatsAppControl(Context ctx, JSONObject req, JSONArray steps) {
        String subAction = req.optString("subAction", "open").trim().toLowerCase(Locale.ROOT);
        String contact = req.optString("contact", req.optString("targetPerson", "")).trim();
        String query = req.optString("query", "").trim();
        String messageText = req.optString("messageText", req.optString("text", "")).trim();
        boolean confirmedByUser = req.optBoolean("confirmedByUser", false);

        Context safeCtx = ctx != null ? ctx : this;
        String waPkg = resolveInstalledWhatsAppPackage(safeCtx);
        JSONObject result = new JSONObject();

        if (waPkg.isEmpty()) {
            return buildResult(result, false, getSafeActivePackage(), steps,
                    "not_installed", "whatsapp_not_installed",
                    "Phone mein WhatsApp install nahi mili.");
        }

        if ("navigate_back".equals(subAction)) {
            boolean ok = performGlobalAction(GLOBAL_ACTION_BACK);
            steps.put("Navigated back in WhatsApp");
            return buildResult(result, ok, getSafeActivePackage(), steps,
                    ok ? "verified_complete" : "failed",
                    ok ? "" : "back_failed",
                    ok ? "WhatsApp mein pichhli screen par aa gaye." : "Back nahi ho paya.");
        }

        if ("open".equals(subAction)) {
            boolean launched = launchPackageSafe(safeCtx, waPkg);
            steps.put("Launched WhatsApp (" + waPkg + ")");
            return buildResult(result, launched, waPkg, steps,
                    launched ? "verified_complete" : "failed",
                    launched ? "" : "launch_failed",
                    launched ? "WhatsApp khol diya hai." : "WhatsApp open nahi ho paya.");
        }

        if ("read_visible_messages".equals(subAction)) {
            if (!isWhatsAppPackage(getSafeActivePackage())) {
                return buildResult(result, false, getSafeActivePackage(), steps,
                        "wrong_app", "whatsapp_not_active",
                        "Visible messages padhne ke liye pehle WhatsApp chat khuli honi chahiye.");
            }
            return readWhatsAppVisibleMessages(steps);
        }

        if ("search_chats".equals(subAction) && !query.isEmpty()) {
            if (!isWhatsAppPackage(getSafeActivePackage())) {
                launchPackageSafe(safeCtx, waPkg);
                sleepQuietly(850);
            }
            boolean ok = enterWhatsAppSearch(query, steps);
            return buildResult(result, ok, waPkg, steps,
                    ok ? "verified_complete" : "failed",
                    ok ? "" : "whatsapp_search_failed",
                    ok ? ("WhatsApp mein '" + query + "' search kar diya hai.") : "WhatsApp search box nahi mila.");
        }

        if ("open_chat".equals(subAction) && !contact.isEmpty()) {
            if (!isWhatsAppPackage(getSafeActivePackage())) {
                launchPackageSafe(safeCtx, waPkg);
                sleepQuietly(850);
            }
            boolean ok = openWhatsAppChatByName(contact, "", false, steps);
            return buildResult(result, ok, waPkg, steps,
                    ok ? "executing_steps" : "failed",
                    ok ? "" : "contact_not_found",
                    ok ? (contact + " ki WhatsApp chat khol raha hoon.") : (contact + " ki chat nahi mil payi."));
        }

        if ("draft_message".equals(subAction)) {
            if (messageText.isEmpty()) {
                return buildResult(result, false, getSafeActivePackage(), steps,
                        "failed", "empty_message", "Message text khali hai.");
            }
            if (!isWhatsAppPackage(getSafeActivePackage())) {
                launchPackageSafe(safeCtx, waPkg);
                sleepQuietly(850);
            }
            if (!contact.isEmpty() && !isCurrentlyViewingWhatsAppChat(contact)) {
                boolean ok = openWhatsAppChatByName(contact, messageText, false, steps);
                return buildResult(result, ok, waPkg, steps,
                        ok ? "draft_ready_awaiting_confirmation" : "failed",
                        ok ? "" : "draft_failed",
                        ok
                                ? (contact + " ke liye message '" + messageText + "' type kar raha hoon. Bhejne ke liye confirm karein.")
                                : (contact + " ki chat ya message box nahi mila."));
            }
            boolean typed = typeMessageIntoWhatsAppComposer(messageText, steps);
            return buildResult(result, typed, waPkg, steps,
                    typed ? "draft_ready_awaiting_confirmation" : "failed",
                    typed ? "" : "composer_not_found",
                    typed
                            ? ("Message '" + messageText + "' likh diya hai. Bhej doon?")
                            : "WhatsApp message box screen par nahi mila.");
        }

        if ("send_confirmed_message".equals(subAction)) {
            // NON-NEGOTIABLE GUARD: never send WhatsApp message without explicit user confirmation
            if (!confirmedByUser) {
                return buildResult(result, false, getSafeActivePackage(), steps,
                        "confirmation_required", "confirmation_required",
                        "Security rule: Bina user ki clear haan ke WhatsApp message send nahi kiya jayega.");
            }
            if (!isWhatsAppPackage(getSafeActivePackage())) {
                return buildResult(result, false, getSafeActivePackage(), steps,
                        "wrong_app", "whatsapp_not_active",
                        "Message bhejne ke liye WhatsApp chat screen par hona zaroori hai.");
            }
            AccessibilityNodeInfo root = getRootInActiveWindow();
            if (root == null) {
                return buildResult(result, false, getSafeActivePackage(), steps,
                        "failed", "no_active_window", "WhatsApp window active nahi hai.");
            }
            try {
                if (!messageText.isEmpty()) {
                    AccessibilityNodeInfo composer = findWhatsAppMessageComposer(root);
                    if (composer != null) {
                        CharSequence existing = composer.getText();
                        if (existing == null || existing.toString().trim().isEmpty()) {
                            setTextOnNode(composer, messageText);
                            sleepQuietly(180);
                        }
                    }
                }
                AccessibilityNodeInfo sendBtn = findNodeByKeywords(root, new String[]{
                        "send", "भेजें", "com.whatsapp:id/send", "com.whatsapp.w4b:id/send"
                });
                if (sendBtn != null && clickNodeOrParent(sendBtn)) {
                    steps.put("Clicked WhatsApp Send button after explicit confirmation");
                    return buildResult(result, true, waPkg, steps,
                            "verified_complete", "", "Confirmed! Message bhej diya gaya hai.");
                }
                return buildResult(result, false, waPkg, steps,
                        "send_button_not_found", "send_button_not_found",
                        "WhatsApp par Send button nahi mila.");
            } finally {
                try { root.recycle(); } catch (Exception ignored) {}
            }
        }

        return buildResult(result, false, getSafeActivePackage(), steps,
                "unsupported_subaction", "unsupported_subaction",
                "Unknown WhatsApp control: " + subAction);
    }

    private boolean enterWhatsAppSearch(String query, JSONArray steps) {
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return false;
        try {
            AccessibilityNodeInfo searchBox = findNodeByKeywords(root, new String[]{
                    "search_src_text", "search_bar", "ask meta ai or search"
            });
            if (searchBox == null || !searchBox.isEditable()) {
                AccessibilityNodeInfo searchIcon = findNodeByKeywords(root, new String[]{
                        "menuitem_search", "search"
                });
                if (searchIcon != null && clickNodeOrParent(searchIcon)) {
                    steps.put("Clicked WhatsApp Search icon");
                    sleepQuietly(380);
                }
            }
        } finally {
            try { root.recycle(); } catch (Exception ignored) {}
        }

        AccessibilityNodeInfo sRoot = getRootInActiveWindow();
        if (sRoot == null) return false;
        try {
            AccessibilityNodeInfo edit = findFirstEditTextNode(sRoot);
            if (edit != null && setTextOnNode(edit, query)) {
                steps.put("Typed '" + query + "' into WhatsApp search bar");
                return true;
            }
        } finally {
            try { sRoot.recycle(); } catch (Exception ignored) {}
        }
        return false;
    }

    private boolean isCurrentlyViewingWhatsAppChat(String contactName) {
        if (TextUtils.isEmpty(contactName)) return false;
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return false;
        try {
            AccessibilityNodeInfo composer = findWhatsAppMessageComposer(root);
            if (composer == null) return false;
            AccessibilityNodeInfo header = findNodeByKeywords(root, new String[]{
                    "conversation_contact_name"
            });
            if (header != null && header.getText() != null) {
                String headerText = header.getText().toString().toLowerCase(Locale.ROOT);
                return headerText.contains(contactName.toLowerCase(Locale.ROOT));
            }
        } finally {
            try { root.recycle(); } catch (Exception ignored) {}
        }
        return false;
    }

    private boolean openWhatsAppChatByName(String contactName, String draftText, boolean sendConfirmed, JSONArray steps) {
        // Navigate back once if currently inside another WhatsApp conversation
        AccessibilityNodeInfo initialRoot = getRootInActiveWindow();
        if (initialRoot != null) {
            boolean inConversation = false;
            try {
                inConversation = findWhatsAppMessageComposer(initialRoot) != null;
            } finally {
                try { initialRoot.recycle(); } catch (Exception ignored) {}
            }
            if (inConversation) {
                performGlobalAction(GLOBAL_ACTION_BACK);
                sleepQuietly(420);
            }
        }

        boolean searched = enterWhatsAppSearch(contactName, steps);
        if (!searched) return false;

        handler.postDelayed(() -> {
            try {
                AccessibilityNodeInfo root = getRootInActiveWindow();
                if (root == null) return;
                boolean opened = false;
                try {
                    AccessibilityNodeInfo match = findFirstNonEditSuggestionMatching(root, contactName);
                    if (match != null && clickNodeOrParent(match)) {
                        opened = true;
                        steps.put("Opened WhatsApp chat for '" + contactName + "'");
                    }
                } finally {
                    try { root.recycle(); } catch (Exception ignored) {}
                }

                if (opened && !TextUtils.isEmpty(draftText)) {
                    handler.postDelayed(() -> {
                        JSONArray draftSteps = new JSONArray();
                        boolean typed = typeMessageIntoWhatsAppComposer(draftText, draftSteps);
                        saveActionVerificationSnapshot("WHATSAPP_DRAFT", getSafeActivePackage(), typed,
                                typed ? "draft_ready_awaiting_confirmation" : "composer_not_found", draftSteps);
                    }, 700);
                } else {
                    saveActionVerificationSnapshot("WHATSAPP_OPEN_CHAT", getSafeActivePackage(), opened,
                            opened ? "verified_complete" : "contact_not_found", steps);
                }
            } catch (Exception ignored) {}
        }, 700);
        return true;
    }

    private boolean typeMessageIntoWhatsAppComposer(String text, JSONArray steps) {
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return false;
        try {
            AccessibilityNodeInfo composer = findWhatsAppMessageComposer(root);
            if (composer != null && setTextOnNode(composer, text)) {
                steps.put("Entered WhatsApp message draft (Send NOT clicked automatically)");
                return true;
            }
        } finally {
            try { root.recycle(); } catch (Exception ignored) {}
        }
        return false;
    }

    private String readWhatsAppVisibleMessages(JSONArray steps) {
        JSONObject res = new JSONObject();
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) {
            return buildResult(res, false, getSafeActivePackage(), steps,
                    "failed", "no_active_window", "WhatsApp chat window accessible nahi hai.");
        }
        try {
            String chatTitle = "";
            AccessibilityNodeInfo header = findNodeByKeywords(root, new String[]{"conversation_contact_name"});
            if (header != null && header.getText() != null) {
                chatTitle = header.getText().toString().trim();
            }
            Set<String> msgs = new LinkedHashSet<>();
            collectWhatsAppMessages(root, msgs, 15, 0);
            if (msgs.isEmpty()) {
                return buildResult(res, false, getSafeActivePackage(), steps,
                        "no_messages_visible", "no_messages_visible",
                        "Screen par koi readable WhatsApp message nahi mila.");
            }
            StringBuilder out = new StringBuilder();
            for (String m : msgs) {
                if (out.length() > 750) break;
                if (out.length() > 0) out.append("; ");
                out.append(m);
            }
            steps.put("Read visible WhatsApp messages" + (chatTitle.isEmpty() ? "" : " from " + chatTitle));
            res.put("chatTitle", chatTitle);
            res.put("visibleText", out.toString());
            return buildResult(res, true, getSafeActivePackage(), steps,
                    "verified_complete", "",
                    (chatTitle.isEmpty() ? "Visible messages: " : chatTitle + " ke visible messages: ") + out.toString());
        } catch (Exception e) {
            return buildResult(res, false, getSafeActivePackage(), steps,
                    "failed", "read_error", "Messages padhne mein error aayi.");
        } finally {
            try { root.recycle(); } catch (Exception ignored) {}
        }
    }

    // ------------------------------------------------------------------------
    // Event-driven PendingInAppTask compatibility (kept intact)
    // ------------------------------------------------------------------------

    private void executeTaskStageOnTree(AccessibilityNodeInfo root) {
        if (currentTask == null || currentTask.completed) return;

        String intent = currentTask.universalIntent;
        String query = !TextUtils.isEmpty(currentTask.searchQuery)
                ? currentTask.searchQuery
                : currentTask.targetContact;

        if (currentTask.stepStage == 0) {
            if ("OPEN_APP".equals(intent)) {
                recordStep("Verified target app window active: " + currentTask.targetPackage);
                currentTask.stepStage = 3;
                currentTask.completed = true;
                currentTask.verificationStatus = "verified_complete";
                updateVerificationSnapshot();
                return;
            }

            AccessibilityNodeInfo editNode = findFirstEditTextNode(root);
            if (editNode != null && ("TYPE_TEXT".equals(intent) || "SEND_MESSAGE".equals(intent)) && TextUtils.isEmpty(currentTask.targetContact)) {
                boolean typed = setTextOnNode(editNode, currentTask.messageText);
                if (typed) {
                    recordStep("Typed message text into active input field");
                    currentTask.stepStage = 2;
                    if (currentTask.autoSend && "SEND_MESSAGE".equals(intent)) {
                        handler.postDelayed(this::clickSendButtonInActiveWindow, 450);
                    } else {
                        currentTask.completed = true;
                        currentTask.verificationStatus = "verified_complete";
                    }
                    updateVerificationSnapshot();
                    return;
                }
            }

            if (editNode != null && !TextUtils.isEmpty(query)) {
                boolean typed = setTextOnNode(editNode, query);
                if (typed) {
                    recordStep("Entered search query '" + query + "' into input box");
                    currentTask.stepStage = 2;
                    if ("SEARCH_IN_APP".equals(intent) || "SHOW_RESULTS".equals(intent)) {
                        currentTask.completed = true;
                        currentTask.verificationStatus = "verified_complete";
                    } else {
                        handler.postDelayed(() -> selectResultOrSubmitInActiveWindow(query), 700);
                    }
                    updateVerificationSnapshot();
                    return;
                }
            }

            AccessibilityNodeInfo searchTrigger = findNodeByKeywords(root, new String[]{
                "search", "explore", "find", "खोजें", "सर्च"
            });
            if (searchTrigger != null && clickNodeOrParent(searchTrigger)) {
                recordStep("Clicked in-app Search button/tab");
                currentTask.stepStage = 1;
                updateVerificationSnapshot();
            }
            return;
        }

        if (currentTask.stepStage == 1 && !TextUtils.isEmpty(query)) {
            AccessibilityNodeInfo editNode = findFirstEditTextNode(root);
            if (editNode != null && setTextOnNode(editNode, query)) {
                recordStep("Injected query '" + query + "' into search field");
                currentTask.stepStage = 2;
                if ("SEARCH_IN_APP".equals(intent) || "SHOW_RESULTS".equals(intent)) {
                    currentTask.completed = true;
                    currentTask.verificationStatus = "verified_complete";
                } else {
                    handler.postDelayed(() -> selectResultOrSubmitInActiveWindow(query), 800);
                }
                updateVerificationSnapshot();
            }
        }
    }

    private void selectResultOrSubmitInActiveWindow(String query) {
        if (currentTask == null || currentTask.completed) return;
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return;
        try {
            List<AccessibilityNodeInfo> matches = root.findAccessibilityNodeInfosByText(query);
            if (matches != null) {
                for (AccessibilityNodeInfo node : matches) {
                    if (node == null) continue;
                    String cls = node.getClassName() != null ? node.getClassName().toString() : "";
                    if (cls.contains("EditText")) continue;
                    if (clickNodeOrParent(node)) {
                        recordStep("Selected matching in-app result for '" + query + "'");
                        currentTask.stepStage = 3;
                        if (currentTask.autoPlay || "PLAY_CONTENT".equals(currentTask.universalIntent)) {
                            handler.postDelayed(this::clickPlayButtonIfPresent, 1100);
                        } else if (!TextUtils.isEmpty(currentTask.messageText)
                                && ("TYPE_TEXT".equals(currentTask.universalIntent) || "SEND_MESSAGE".equals(currentTask.universalIntent))) {
                            handler.postDelayed(this::typeAndOptionallySendMessageAfterContactSelect, 900);
                        } else {
                            currentTask.completed = true;
                            currentTask.verificationStatus = "verified_complete";
                            updateVerificationSnapshot();
                        }
                        return;
                    }
                }
            }
            currentTask.verificationStatus = "search_submitted_awaiting_selection";
            updateVerificationSnapshot();
        } catch (Exception ignored) {
        } finally {
            try { root.recycle(); } catch (Exception ignored) {}
        }
    }

    private void clickPlayButtonIfPresent() {
        if (currentTask == null) return;
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return;
        try {
            AccessibilityNodeInfo playNode = findNodeByKeywords(root, new String[]{
                "play", "watch", "watch now", "resume", "चलाएं", "देखें"
            });
            if (playNode != null && clickNodeOrParent(playNode)) {
                recordStep("Clicked Play/Watch button to start playback");
            }
            currentTask.completed = true;
            currentTask.verificationStatus = "verified_complete";
            updateVerificationSnapshot();
        } catch (Exception ignored) {
        } finally {
            try { root.recycle(); } catch (Exception ignored) {}
        }
    }

    private void typeAndOptionallySendMessageAfterContactSelect() {
        if (currentTask == null) return;
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return;
        try {
            AccessibilityNodeInfo editNode = findFirstEditTextNode(root);
            if (editNode != null && setTextOnNode(editNode, currentTask.messageText)) {
                recordStep("Entered message '" + currentTask.messageText + "' into conversation composer");
                if (currentTask.autoSend && "SEND_MESSAGE".equals(currentTask.universalIntent)) {
                    handler.postDelayed(this::clickSendButtonInActiveWindow, 450);
                } else {
                    currentTask.completed = true;
                    currentTask.verificationStatus = "verified_complete";
                    updateVerificationSnapshot();
                }
            }
        } catch (Exception ignored) {
        } finally {
            try { root.recycle(); } catch (Exception ignored) {}
        }
    }

    private void clickSendButtonInActiveWindow() {
        if (currentTask == null) return;
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return;
        try {
            AccessibilityNodeInfo sendNode = findNodeByKeywords(root, new String[]{
                "send", "भेजें", "submit"
            });
            if (sendNode != null && clickNodeOrParent(sendNode)) {
                recordStep("Clicked Send button to dispatch message");
                currentTask.completed = true;
                currentTask.verificationStatus = "verified_complete";
            } else {
                currentTask.completed = true;
                currentTask.verificationStatus = "partial_typed_awaiting_send";
            }
            updateVerificationSnapshot();
        } catch (Exception ignored) {
        } finally {
            try { root.recycle(); } catch (Exception ignored) {}
        }
    }

    // ------------------------------------------------------------------------
    // Low-Level UI Tree & Gesture Helpers
    // ------------------------------------------------------------------------

    private boolean performScrollDirection(String direction) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            DisplayMetrics dm = getResources().getDisplayMetrics();
            float w = dm.widthPixels;
            float h = dm.heightPixels;
            float x1 = w * 0.50f, y1 = h * 0.72f;
            float x2 = w * 0.50f, y2 = h * 0.28f;
            if ("up".equals(direction)) {
                y1 = h * 0.30f;
                y2 = h * 0.75f;
            } else if ("left".equals(direction)) {
                x1 = w * 0.80f; y1 = h * 0.50f;
                x2 = w * 0.20f; y2 = h * 0.50f;
            } else if ("right".equals(direction)) {
                x1 = w * 0.20f; y1 = h * 0.50f;
                x2 = w * 0.80f; y2 = h * 0.50f;
            }
            if (performSwipeGestureSync(x1, y1, x2, y2, 260)) {
                return true;
            }
        }
        AccessibilityNodeInfo root = getRootInActiveWindow();
        if (root == null) return false;
        try {
            AccessibilityNodeInfo scrollable = findScrollableNode(root);
            if (scrollable != null) {
                int action = "up".equals(direction) || "right".equals(direction)
                        ? AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD
                        : AccessibilityNodeInfo.ACTION_SCROLL_FORWARD;
                return scrollable.performAction(action);
            }
        } finally {
            try { root.recycle(); } catch (Exception ignored) {}
        }
        return false;
    }

    private boolean performTapGestureSync(float x, float y) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return false;
        Path path = new Path();
        path.moveTo(x, y);
        GestureDescription.StrokeDescription stroke = new GestureDescription.StrokeDescription(path, 0, 45);
        GestureDescription gesture = new GestureDescription.Builder().addStroke(stroke).build();
        return dispatchGestureSync(gesture, 800);
    }

    private boolean performSwipeGestureSync(float x1, float y1, float x2, float y2, long durationMs) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return false;
        Path path = new Path();
        path.moveTo(x1, y1);
        path.lineTo(x2, y2);
        GestureDescription.StrokeDescription stroke = new GestureDescription.StrokeDescription(path, 0, durationMs);
        GestureDescription gesture = new GestureDescription.Builder().addStroke(stroke).build();
        return dispatchGestureSync(gesture, durationMs + 700);
    }

    private boolean dispatchGestureSync(GestureDescription gesture, long timeoutMs) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return false;
        final boolean[] completed = new boolean[]{false};
        if (Looper.myLooper() == Looper.getMainLooper()) {
            return dispatchGesture(gesture, null, null);
        }
        CountDownLatch latch = new CountDownLatch(1);
        boolean started = dispatchGesture(gesture, new GestureResultCallback() {
            @Override
            public void onCompleted(GestureDescription gestureDescription) {
                completed[0] = true;
                latch.countDown();
            }

            @Override
            public void onCancelled(GestureDescription gestureDescription) {
                latch.countDown();
            }
        }, handler);
        if (!started) return false;
        try {
            latch.await(timeoutMs, TimeUnit.MILLISECONDS);
        } catch (InterruptedException ignored) {}
        return completed[0];
    }

    private boolean dismissUnexpectedPopupInternal(AccessibilityNodeInfo root, JSONArray steps) {
        String[] safeDismissKeywords = new String[]{
                "skip ads", "skip ad", "skip", "not now", "no thanks", "maybe later", "dismiss", "close ad", "got it"
        };
        AccessibilityNodeInfo popupBtn = findNodeByKeywords(root, safeDismissKeywords);
        if (popupBtn != null && clickNodeOrParent(popupBtn)) {
            steps.put("Dismissed popup/ad overlay automatically");
            sleepQuietly(300);
            return true;
        }
        return false;
    }

    private void collectReadableTexts(AccessibilityNodeInfo node, Set<String> out, int limit, int depth) {
        if (node == null || out.size() >= limit || depth > 22) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.JELLY_BEAN_MR2 && node.isPassword()) return;

        CharSequence textCs = node.getText();
        String cls = node.getClassName() != null ? node.getClassName().toString() : "";
        if (textCs != null && !cls.contains("EditText")) {
            String t = textCs.toString().replaceAll("\\s+", " ").trim();
            if (t.length() >= 2 && t.length() <= 220) {
                out.add(t);
            }
        }
        int count = node.getChildCount();
        for (int i = 0; i < count && out.size() < limit; i++) {
            AccessibilityNodeInfo child = node.getChild(i);
            if (child != null) {
                collectReadableTexts(child, out, limit, depth + 1);
                try { child.recycle(); } catch (Exception ignored) {}
            }
        }
    }

    private void collectWhatsAppMessages(AccessibilityNodeInfo node, Set<String> out, int limit, int depth) {
        if (node == null || out.size() >= limit || depth > 22) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.JELLY_BEAN_MR2 && node.isPassword()) return;

        String viewId = "";
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.JELLY_BEAN_MR2 && node.getViewIdResourceName() != null) {
            viewId = node.getViewIdResourceName().toLowerCase(Locale.ROOT);
        }
        String cls = node.getClassName() != null ? node.getClassName().toString() : "";
        if (!cls.contains("EditText") && (viewId.contains("message_text") || viewId.contains("caption") || viewId.contains("date_wrapper") == false)) {
            CharSequence textCs = node.getText();
            if (textCs != null && viewId.contains("message_text")) {
                String t = textCs.toString().replaceAll("\\s+", " ").trim();
                if (!t.isEmpty() && t.length() <= 240) {
                    out.add(t);
                }
            }
        }
        int count = node.getChildCount();
        for (int i = 0; i < count && out.size() < limit; i++) {
            AccessibilityNodeInfo child = node.getChild(i);
            if (child != null) {
                collectWhatsAppMessages(child, out, limit, depth + 1);
                try { child.recycle(); } catch (Exception ignored) {}
            }
        }
        if (depth == 0 && out.isEmpty()) {
            collectReadableTexts(node, out, limit, 0);
        }
    }

    private AccessibilityNodeInfo findWhatsAppMessageComposer(AccessibilityNodeInfo root) {
        AccessibilityNodeInfo byId = findNodeByKeywords(root, new String[]{
                "com.whatsapp:id/entry", "com.whatsapp.w4b:id/entry"
        });
        if (byId != null) return byId;
        return findFirstEditTextNode(root);
    }

    private AccessibilityNodeInfo findFirstNonEditSuggestionMatching(AccessibilityNodeInfo node, String query) {
        if (node == null || query == null) return null;
        List<AccessibilityNodeInfo> matches = node.findAccessibilityNodeInfosByText(query);
        if (matches != null) {
            for (AccessibilityNodeInfo m : matches) {
                if (m == null) continue;
                String cls = m.getClassName() != null ? m.getClassName().toString() : "";
                if (cls.contains("EditText")) continue;
                return m;
            }
        }
        return findNodeByTextOrDescContains(node, query, true);
    }

    private AccessibilityNodeInfo findChannelRowMatching(AccessibilityNodeInfo node, String channelName) {
        String lowerName = channelName.toLowerCase(Locale.ROOT);
        return findChannelRecursive(node, lowerName, 0);
    }

    private AccessibilityNodeInfo findChannelRecursive(AccessibilityNodeInfo node, String lowerName, int depth) {
        if (node == null || depth > 22) return null;
        String cls = node.getClassName() != null ? node.getClassName().toString() : "";
        if (!cls.contains("EditText")) {
            String text = node.getText() != null ? node.getText().toString().toLowerCase(Locale.ROOT) : "";
            String desc = node.getContentDescription() != null ? node.getContentDescription().toString().toLowerCase(Locale.ROOT) : "";
            String viewId = Build.VERSION.SDK_INT >= Build.VERSION_CODES.JELLY_BEAN_MR2 && node.getViewIdResourceName() != null
                    ? node.getViewIdResourceName().toLowerCase(Locale.ROOT)
                    : "";
            if ((text.contains(lowerName) || desc.contains(lowerName))
                    && (viewId.contains("channel") || desc.contains("channel") || text.equals(lowerName) || desc.contains("subscribers"))) {
                return node;
            }
        }
        int count = node.getChildCount();
        for (int i = 0; i < count; i++) {
            AccessibilityNodeInfo child = node.getChild(i);
            if (child != null) {
                AccessibilityNodeInfo found = findChannelRecursive(child, lowerName, depth + 1);
                if (found != null) {
                    if (found != child) {
                        try { child.recycle(); } catch (Exception ignored) {}
                    }
                    return found;
                }
                try { child.recycle(); } catch (Exception ignored) {}
            }
        }
        return null;
    }

    private AccessibilityNodeInfo findFirstPlayableYouTubeVideoNode(AccessibilityNodeInfo node) {
        if (node == null) return null;
        return findVideoNodeRecursive(node, 0);
    }

    private AccessibilityNodeInfo findVideoNodeRecursive(AccessibilityNodeInfo node, int depth) {
        if (node == null || depth > 24) return null;
        String desc = node.getContentDescription() != null ? node.getContentDescription().toString().toLowerCase(Locale.ROOT) : "";
        String viewId = Build.VERSION.SDK_INT >= Build.VERSION_CODES.JELLY_BEAN_MR2 && node.getViewIdResourceName() != null
                ? node.getViewIdResourceName().toLowerCase(Locale.ROOT)
                : "";
        if ((viewId.contains("video_info_view") || viewId.contains("thumbnail") || (!desc.isEmpty() && (desc.contains("views") || desc.contains("ago"))))
                && !desc.contains("shorts")
                && !desc.contains("advertisement")
                && !desc.contains("sponsored")
                && !desc.contains("promoted")
                && !desc.contains("ad ·")) {
            return node;
        }
        int count = node.getChildCount();
        for (int i = 0; i < count; i++) {
            AccessibilityNodeInfo child = node.getChild(i);
            if (child != null) {
                AccessibilityNodeInfo found = findVideoNodeRecursive(child, depth + 1);
                if (found != null) {
                    if (found != child) {
                        try { child.recycle(); } catch (Exception ignored) {}
                    }
                    return found;
                }
                try { child.recycle(); } catch (Exception ignored) {}
            }
        }
        return null;
    }

    private AccessibilityNodeInfo findScrollableNode(AccessibilityNodeInfo node) {
        if (node == null) return null;
        if (node.isScrollable()) return node;
        int count = node.getChildCount();
        for (int i = 0; i < count; i++) {
            AccessibilityNodeInfo child = node.getChild(i);
            if (child != null) {
                AccessibilityNodeInfo found = findScrollableNode(child);
                if (found != null) {
                    if (found != child) {
                        try { child.recycle(); } catch (Exception ignored) {}
                    }
                    return found;
                }
                try { child.recycle(); } catch (Exception ignored) {}
            }
        }
        return null;
    }

    private AccessibilityNodeInfo findFirstEditTextNode(AccessibilityNodeInfo node) {
        if (node == null) return null;
        CharSequence cls = node.getClassName();
        if (cls != null && (cls.toString().contains("EditText") || node.isEditable())) {
            return node;
        }
        int count = node.getChildCount();
        for (int i = 0; i < count; i++) {
            AccessibilityNodeInfo child = node.getChild(i);
            if (child != null) {
                AccessibilityNodeInfo found = findFirstEditTextNode(child);
                if (found != null) {
                    if (found != child) {
                        try { child.recycle(); } catch (Exception ignored) {}
                    }
                    return found;
                }
                try { child.recycle(); } catch (Exception ignored) {}
            }
        }
        return null;
    }

    private AccessibilityNodeInfo findNodeByTextOrDescContains(AccessibilityNodeInfo node, String query, boolean skipEditText) {
        if (node == null || query == null) return null;
        String q = query.toLowerCase(Locale.ROOT).trim();
        if (q.isEmpty()) return null;

        String cls = node.getClassName() != null ? node.getClassName().toString() : "";
        if (!(skipEditText && cls.contains("EditText"))) {
            String text = node.getText() != null ? node.getText().toString().toLowerCase(Locale.ROOT) : "";
            String desc = node.getContentDescription() != null ? node.getContentDescription().toString().toLowerCase(Locale.ROOT) : "";
            if (text.contains(q) || desc.contains(q)) {
                return node;
            }
        }
        int count = node.getChildCount();
        for (int i = 0; i < count; i++) {
            AccessibilityNodeInfo child = node.getChild(i);
            if (child != null) {
                AccessibilityNodeInfo found = findNodeByTextOrDescContains(child, q, skipEditText);
                if (found != null) {
                    if (found != child) {
                        try { child.recycle(); } catch (Exception ignored) {}
                    }
                    return found;
                }
                try { child.recycle(); } catch (Exception ignored) {}
            }
        }
        return null;
    }

    private AccessibilityNodeInfo findNodeByKeywords(AccessibilityNodeInfo node, String[] keywords) {
        if (node == null) return null;
        String text = node.getText() != null ? node.getText().toString().toLowerCase(Locale.ROOT).trim() : "";
        String desc = node.getContentDescription() != null ? node.getContentDescription().toString().toLowerCase(Locale.ROOT).trim() : "";
        String viewId = "";
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.JELLY_BEAN_MR2 && node.getViewIdResourceName() != null) {
            viewId = node.getViewIdResourceName().toLowerCase(Locale.ROOT);
        }

        for (String kw : keywords) {
            if (text.equals(kw) || desc.contains(kw) || viewId.contains(kw)) {
                return node;
            }
        }

        int count = node.getChildCount();
        for (int i = 0; i < count; i++) {
            AccessibilityNodeInfo child = node.getChild(i);
            if (child != null) {
                AccessibilityNodeInfo found = findNodeByKeywords(child, keywords);
                if (found != null) {
                    if (found != child) {
                        try { child.recycle(); } catch (Exception ignored) {}
                    }
                    return found;
                }
                try { child.recycle(); } catch (Exception ignored) {}
            }
        }
        return null;
    }

    private boolean clickNodeOrParent(AccessibilityNodeInfo node) {
        AccessibilityNodeInfo cur = node;
        int depth = 0;
        while (cur != null && depth < 6) {
            if (cur.isClickable()) {
                return cur.performAction(AccessibilityNodeInfo.ACTION_CLICK);
            }
            cur = cur.getParent();
            depth++;
        }
        if (node != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            Rect rect = new Rect();
            node.getBoundsInScreen(rect);
            if (!rect.isEmpty()) {
                return performTapGestureSync(rect.centerX(), rect.centerY());
            }
        }
        return false;
    }

    private boolean setTextOnNode(AccessibilityNodeInfo node, String text) {
        if (node == null || text == null) return false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            node.performAction(AccessibilityNodeInfo.ACTION_CLICK);
            node.performAction(AccessibilityNodeInfo.ACTION_FOCUS);
            Bundle args = new Bundle();
            args.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text);
            return node.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args);
        }
        return false;
    }

    private String resolveInstalledYouTubePackage(Context ctx) {
        String[] candidates = new String[]{
                "com.google.android.youtube",
                "app.revanced.android.youtube",
                "app.rvx.android.youtube"
        };
        PackageManager pm = ctx.getPackageManager();
        for (String pkg : candidates) {
            try {
                if (pm.getLaunchIntentForPackage(pkg) != null) return pkg;
            } catch (Exception ignored) {}
        }
        return "";
    }

    private String resolveInstalledWhatsAppPackage(Context ctx) {
        String[] candidates = new String[]{"com.whatsapp", "com.whatsapp.w4b"};
        PackageManager pm = ctx.getPackageManager();
        for (String pkg : candidates) {
            try {
                if (pm.getLaunchIntentForPackage(pkg) != null) return pkg;
            } catch (Exception ignored) {}
        }
        return "";
    }

    private boolean isYouTubePackage(String pkg) {
        if (pkg == null) return false;
        String lower = pkg.toLowerCase(Locale.ROOT);
        return lower.equals("com.google.android.youtube")
                || lower.contains("revanced.android.youtube")
                || lower.contains("rvx.android.youtube")
                || lower.contains("morphe");
    }

    private boolean isWhatsAppPackage(String pkg) {
        if (pkg == null) return false;
        return "com.whatsapp".equalsIgnoreCase(pkg) || "com.whatsapp.w4b".equalsIgnoreCase(pkg);
    }

    private static boolean launchPackageSafe(Context ctx, String pkg) {
        if (ctx == null || TextUtils.isEmpty(pkg)) return false;
        try {
            PackageManager pm = ctx.getPackageManager();
            Intent launchIntent = pm.getLaunchIntentForPackage(pkg);
            if (launchIntent != null) {
                launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(launchIntent);
                return true;
            }
        } catch (Exception ignored) {}
        return false;
    }

    private static boolean launchUriSafe(Context ctx, String url) {
        if (ctx == null || TextUtils.isEmpty(url)) return false;
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, android.net.Uri.parse(url));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(intent);
            return true;
        } catch (Exception ignored) {}
        return false;
    }

    private String buildResult(
            JSONObject obj,
            boolean success,
            String activePkg,
            JSONArray steps,
            String status,
            String failureReason,
            String details
    ) {
        try {
            obj.put("success", success);
            obj.put("activePackage", activePkg != null ? activePkg : "");
            obj.put("executedSteps", steps != null ? steps : new JSONArray());
            obj.put("verificationStatus", status != null ? status : (success ? "verified_complete" : "failed"));
            obj.put("failureReason", failureReason != null ? failureReason : "");
            obj.put("details", details != null ? details : "");
            obj.put("requiresAccessibilityPermission", false);
            saveActionVerificationSnapshot("UI_AUTOMATION", obj.optString("activePackage"), success, obj.optString("verificationStatus"), steps);
        } catch (Exception ignored) {}
        return obj.toString();
    }

    private void sleepQuietly(long ms) {
        try {
            if (Looper.myLooper() != Looper.getMainLooper()) {
                Thread.sleep(ms);
            }
        } catch (InterruptedException ignored) {}
    }

    private void recordStep(String detail) {
        if (currentTask != null) {
            currentTask.executedSteps.put(detail);
        }
    }

    @Override
    public void onInterrupt() {}

    @Override
    public void onDestroy() {
        if (instance == this) {
            instance = null;
        }
        super.onDestroy();
    }
}
