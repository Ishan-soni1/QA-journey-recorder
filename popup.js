const userGoalInput = document.getElementById("userGoalInput");
const moduleInput = document.getElementById("moduleInput");
const featureInput = document.getElementById("featureInput");
const prdInput = document.getElementById("prdInput");
const testPlanInput = document.getElementById("testPlanInput");
const debugDownloadInput = document.getElementById("debugDownloadInput");

const startBtn = document.getElementById("startBtn");
const stopBtn = document.getElementById("stopBtn");
const clearBtn = document.getElementById("clearBtn");

const statusText = document.getElementById("statusText");
const recordingDot = document.getElementById("recordingDot");
const recordingLabel = document.getElementById("recordingLabel");
const eventCount = document.getElementById("eventCount");

function setStatus(message) {
  statusText.textContent = message;
}

function setRecordingUi(isRecording, count = 0) {
  recordingDot.classList.toggle("on", isRecording);
  recordingDot.classList.toggle("off", !isRecording);

  recordingLabel.textContent = isRecording ? "Recording" : "Idle";
  eventCount.textContent = `${count} events`;

  startBtn.disabled = isRecording;
  stopBtn.disabled = !isRecording;
}

function getUserInputs() {
  return {
    userGoal: userGoalInput.value.trim(),
    module: moduleInput.value.trim(),
    feature: featureInput.value.trim(),
    prdText: prdInput.value.trim(),
    testPlanText: testPlanInput.value.trim()
  };
}

function saveFormValues() {
  chrome.storage.local.set({
    qaMindForm: {
      userGoal: userGoalInput.value,
      module: moduleInput.value,
      feature: featureInput.value,
      prdText: prdInput.value,
      testPlanText: testPlanInput.value,
      debugDownload: debugDownloadInput.checked
    }
  });
}

function loadFormValues() {
  chrome.storage.local.get(["qaMindForm"], (result) => {
    const form = result.qaMindForm || {};

    userGoalInput.value = form.userGoal || "";
    moduleInput.value = form.module || "";
    featureInput.value = form.feature || "";
    prdInput.value = form.prdText || "";
    testPlanInput.value = form.testPlanText || "";
    debugDownloadInput.checked = Boolean(form.debugDownload);
  });
}

function getTimestampFilePart() {
  return new Date()
    .toISOString()
    .replace(/[:.]/g, "-")
    .replace("T", "_")
    .slice(0, 19);
}

function fallbackAnchorDownload(filename, jsonText) {
  const blob = new Blob([jsonText], {
    type: "application/json"
  });

  const url = URL.createObjectURL(blob);

  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = "none";

  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();

  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 10000);
}

function downloadJson(filename, data) {
  return new Promise((resolve, reject) => {
    try {
      const jsonText = JSON.stringify(data, null, 2);

      if (!jsonText || jsonText === "undefined") {
        reject(new Error("JSON data was empty or undefined."));
        return;
      }

      const blob = new Blob([jsonText], {
        type: "application/json"
      });

      const url = URL.createObjectURL(blob);

      if (!chrome.downloads || !chrome.downloads.download) {
        fallbackAnchorDownload(filename, jsonText);
        resolve();
        return;
      }

      chrome.downloads.download(
        {
          url,
          filename,
          saveAs: false,
          conflictAction: "uniquify"
        },
        (downloadId) => {
          const chromeError = chrome.runtime.lastError;

          setTimeout(() => {
            URL.revokeObjectURL(url);
          }, 10000);

          if (chromeError) {
            console.warn("downloads API failed, using fallback:", chromeError.message);
            fallbackAnchorDownload(filename, jsonText);
            resolve();
            return;
          }

          if (!downloadId) {
            console.warn("Download ID missing, using fallback.");
            fallbackAnchorDownload(filename, jsonText);
            resolve();
            return;
          }

          resolve(downloadId);
        }
      );
    } catch (error) {
      reject(error);
    }
  });
}

function getActiveTab(callback) {
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    callback(tabs[0]);
  });
}

function refreshState() {
  chrome.storage.local.get(["isRecording", "events"], (result) => {
    const isRecording = Boolean(result.isRecording);
    const count = (result.events || []).length;

    setRecordingUi(isRecording, count);
    setStatus(isRecording ? "Recording current tab journey." : "Ready.");
  });
}

startBtn.addEventListener("click", () => {
  const userInputs = getUserInputs();
  saveFormValues();

  getActiveTab((tab) => {
    if (!tab || !tab.id) {
      setStatus("No active tab found.");
      return;
    }

    chrome.runtime.sendMessage(
      {
        type: "START_RECORDING",
        tabId: tab.id,
        tabUrl: tab.url || "",
        tabTitle: tab.title || "",
        ...userInputs
      },
      (response) => {
        const chromeError = chrome.runtime.lastError;

        if (chromeError) {
          setStatus("Start failed: " + chromeError.message);
          return;
        }

        if (!response || !response.success) {
          setStatus("Could not start recording.");
          return;
        }

        if (response.warning) {
          setStatus("Recording started, but tab hook warning: " + response.warning);
        } else {
          setStatus("Recording started.");
        }
        refreshState();
      }
    );
  });
});

stopBtn.addEventListener("click", () => {
  saveFormValues();

  stopBtn.disabled = true;
  setStatus("Stopping recording and preparing JSON...");

  chrome.runtime.sendMessage({ type: "STOP_RECORDING" }, async (response) => {
    const chromeError = chrome.runtime.lastError;

    if (chromeError) {
      setStatus("Stop failed: " + chromeError.message);
      refreshState();
      return;
    }

    if (!response || !response.success) {
      setStatus("Could not stop recording.");
      refreshState();
      return;
    }

    try {
      if (typeof buildAiReadyRecording !== "function") {
        throw new Error("buildAiReadyRecording() not found. Check that processor.js is loaded before popup.js.");
      }

      const rawRecording = {
        session: response.session || {},
        events: response.events || []
      };

      const aiReadyRecording = buildAiReadyRecording(rawRecording);

      if (!aiReadyRecording || !aiReadyRecording.qwenPayload) {
        throw new Error("AI-ready recording was not generated correctly.");
      }

      const timestamp = getTimestampFilePart();

      await downloadJson(
        `qa-mind-ai-ready-recording-${timestamp}.json`,
        aiReadyRecording
      );

      if (debugDownloadInput.checked) {
        if (typeof buildDebugRecording !== "function") {
          throw new Error("buildDebugRecording() not found. Check processor.js.");
        }

        const debugRecording = buildDebugRecording(rawRecording);

        await downloadJson(
          `qa-mind-full-debug-recording-${timestamp}.json`,
          debugRecording
        );
      }

      setStatus("Downloaded compact AI-ready JSON.");
    } catch (error) {
      console.error("QA Mind stop/download error:", error);
      setStatus("Error: " + error.message);
    }

    refreshState();
  });
});

clearBtn.addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "CLEAR_RECORDING" }, (response) => {
    const chromeError = chrome.runtime.lastError;

    if (chromeError) {
      setStatus("Clear failed: " + chromeError.message);
      return;
    }

    if (!response || !response.success) {
      setStatus("Could not clear recording.");
      return;
    }

    setStatus("Recording cleared.");
    refreshState();
  });
});

[
  userGoalInput,
  moduleInput,
  featureInput,
  prdInput,
  testPlanInput,
  debugDownloadInput
].forEach((element) => {
  element.addEventListener("change", saveFormValues);
  element.addEventListener("input", saveFormValues);
});

loadFormValues();
refreshState();

setInterval(refreshState, 1000);