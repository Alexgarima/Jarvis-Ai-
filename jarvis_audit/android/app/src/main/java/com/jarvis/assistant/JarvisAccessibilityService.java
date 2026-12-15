package com.jarvis.assistant;

import android.accessibilityservice.AccessibilityService;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.TextUtils;
import android.view.accessibility.AccessibilityEvent;
import android.view.accessibility.AccessibilityNodeInfo;
import java.util.List;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONObject;

public class JarvisAccessibilityService extends AccessibilityService {
    private static JarvisAccessibilityService instance;
    private final Handler handler = new Handler(Looper.getMainLooper());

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

    private static void updateVerificationSnapshot() {
        try {
            JSONObject obj = new JSONObject();
            obj.put("serviceConnected", instance != null);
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

    @Override
    protected void onServiceConnected() {
        super.onServiceConnected();
        instance = this;
        updateVerificationSnapshot();
    }

    @Override
    public void onAccessibilityEvent(AccessibilityEvent event) {
        if (event == null || currentTask == null || currentTask.completed) {
            return;
        }
        // Expire stale tasks older than 25 seconds
        if (System.currentTimeMillis() - currentTask.createdAt > 25000) {
            currentTask.completed = true;
            currentTask.verificationStatus = "timeout_partial_completion";
            updateVerificationSnapshot();
            return;
        }

        CharSequence pkgCs = event.getPackageName();
        String activePkg = pkgCs != null ? pkgCs.toString() : "";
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

    private void executeTaskStageOnTree(AccessibilityNodeInfo root) {
        if (currentTask == null || currentTask.completed) return;

        String intent = currentTask.universalIntent;
        String query = !TextUtils.isEmpty(currentTask.searchQuery)
                ? currentTask.searchQuery
                : currentTask.targetContact;

        // Stage 0: Find an EditText or Search button inside the target app
        if (currentTask.stepStage == 0) {
            if ("OPEN_APP".equals(intent)) {
                recordStep("Verified target app window active: " + currentTask.targetPackage);
                currentTask.stepStage = 3;
                currentTask.completed = true;
                currentTask.verificationStatus = "verified_complete";
                updateVerificationSnapshot();
                return;
            }

            // If typing or sending a message and an input field is already visible
            AccessibilityNodeInfo editNode = findFirstEditTextNode(root);
            if (editNode != null && ("TYPE_TEXT".equals(intent) || "SEND_MESSAGE".equals(intent)) && TextUtils.isEmpty(currentTask.targetContact)) {
                boolean typed = setTextOnNode(editNode, currentTask.messageText);
                if (typed) {
                    recordStep("Typed message text into active input field");
                    currentTask.stepStage = 2;
                    if (currentTask.autoSend && "SEND_MESSAGE".equals(intent)) {
                        handler.postDelayed(() -> clickSendButtonInActiveWindow(), 450);
                    } else {
                        currentTask.completed = true;
                        currentTask.verificationStatus = "verified_complete";
                    }
                    updateVerificationSnapshot();
                    return;
                }
            }

            // Look for Search input or Search icon/tab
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

        // Stage 1: Search UI was opened; now locate EditText and inject query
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
                    if (cls.contains("EditText")) continue; // Skip the search box itself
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
            try {
                root.recycle();
            } catch (Exception ignored) {}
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
            try {
                root.recycle();
            } catch (Exception ignored) {}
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
            try {
                root.recycle();
            } catch (Exception ignored) {}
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
            try {
                root.recycle();
            } catch (Exception ignored) {}
        }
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
                if (found != null) return found;
            }
        }
        return null;
    }

    private AccessibilityNodeInfo findNodeByKeywords(AccessibilityNodeInfo node, String[] keywords) {
        if (node == null) return null;
        String text = node.getText() != null ? node.getText().toString().toLowerCase(Locale.ROOT) : "";
        String desc = node.getContentDescription() != null ? node.getContentDescription().toString().toLowerCase(Locale.ROOT) : "";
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
                if (found != null) return found;
            }
        }
        return null;
    }

    private boolean clickNodeOrParent(AccessibilityNodeInfo node) {
        AccessibilityNodeInfo cur = node;
        int depth = 0;
        while (cur != null && depth < 5) {
            if (cur.isClickable()) {
                return cur.performAction(AccessibilityNodeInfo.ACTION_CLICK);
            }
            cur = cur.getParent();
            depth++;
        }
        return false;
    }

    private boolean setTextOnNode(AccessibilityNodeInfo node, String text) {
        if (node == null || text == null) return false;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            node.performAction(AccessibilityNodeInfo.ACTION_FOCUS);
            Bundle args = new Bundle();
            args.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text);
            return node.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args);
        }
        return false;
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
