function generateId(prefix) {
  return prefix + "_" + Date.now() + "_" + Math.random().toString(36).slice(2);
}

function cleanUrl(rawUrl) {
  try {
    const url = new URL(rawUrl);

    return {
      fullUrl: url.origin + url.pathname,
      origin: url.origin,
      path: url.pathname
    };
  } catch (error) {
    return {
      fullUrl: rawUrl || "",
      origin: "",
      path: rawUrl || ""
    };
  }
}

function saveEvent(event, sendResponse = null) {
  chrome.storage.local.get(
    ["isRecording", "events", "sessionId"],
    (result) => {
      if (!result.isRecording) {
        if (sendResponse) {
          sendResponse({
            success: false,
            reason: "Not recording"
          });
        }
        return;
      }

      const events = result.events || [];

      const finalEvent = {
        ...event,
        sessionId: result.sessionId,
        sequence: events.length + 1
      };

      events.push(finalEvent);

      chrome.storage.local.set({ events }, () => {
        if (sendResponse) {
          sendResponse({
            success: true
          });
        }
      });
    }
  );
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "START_RECORDING") {
    const sessionId = "session_" + Date.now();

    const session = {
      sessionId,
      startedAt: new Date().toISOString(),
      endedAt: null,

      module: message.module || "",
      feature: message.feature || "",
      prdText: message.prdText || "",
      testPlanText: message.testPlanText || "",

      startPage: {
        url: message.tabUrl || "",
        title: message.tabTitle || ""
      },

      recordingTabId: message.tabId
    };

    chrome.storage.local.set(
      {
        isRecording: true,
        sessionId,
        session,
        recordingTabId: message.tabId,
        events: []
      },
      () => {
        sendResponse({
          success: true,
          sessionId
        });
      }
    );

    return true;
  }

  if (message.type === "STOP_RECORDING") {
    chrome.storage.local.get(
      ["events", "session"],
      (result) => {
        const session = result.session || {};
        session.endedAt = new Date().toISOString();

        chrome.storage.local.set(
          {
            isRecording: false,
            recordingTabId: null,
            session
          },
          () => {
            sendResponse({
              success: true,
              session,
              events: result.events || []
            });
          }
        );
      }
    );

    return true;
  }

  if (message.type === "CLEAR_RECORDING") {
    chrome.storage.local.set(
      {
        isRecording: false,
        sessionId: null,
        session: null,
        recordingTabId: null,
        events: []
      },
      () => {
        sendResponse({
          success: true
        });
      }
    );

    return true;
  }

  if (message.type === "LOG_EVENT") {
    saveEvent(message.event, sendResponse);
    return true;
  }
});

chrome.webRequest.onCompleted.addListener(
  (details) => {
    chrome.storage.local.get(
      ["isRecording", "recordingTabId"],
      (result) => {
        if (!result.isRecording) return;

        if (details.tabId !== result.recordingTabId) return;

        const allowedTypes = [
          "xmlhttprequest",
          "fetch",
          "main_frame",
          "sub_frame"
        ];

        if (!allowedTypes.includes(details.type)) return;

        const cleaned = cleanUrl(details.url);

        const event = {
          eventId: generateId("event"),
          eventType: "network",
          timestamp: new Date(details.timeStamp).toISOString(),

          page: {
            url: "",
            path: "",
            title: ""
          },

          target: null,

          data: {
            action: "request_completed",
            method: details.method,
            url: cleaned.fullUrl,
            origin: cleaned.origin,
            path: cleaned.path,
            statusCode: details.statusCode,
            resourceType: details.type,
            fromCache: details.fromCache || false
          }
        };

        saveEvent(event);
      }
    );
  },
  {
    urls: ["<all_urls>"]
  }
);