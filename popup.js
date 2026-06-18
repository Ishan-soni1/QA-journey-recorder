const startBtn = document.getElementById("startBtn");
const stopBtn = document.getElementById("stopBtn");
const clearBtn = document.getElementById("clearBtn");

const statusDiv = document.getElementById("status");

const moduleInput = document.getElementById("moduleInput");
const featureInput = document.getElementById("featureInput");
const prdInput = document.getElementById("prdInput");
const testPlanInput = document.getElementById("testPlanInput");

function setStatus(text) {
  statusDiv.innerText = "Status: " + text;
}

function downloadJson(filename, data) {
  const json = JSON.stringify(data, null, 2);

  const blob = new Blob([json], {
    type: "application/json"
  });

  const url = URL.createObjectURL(blob);

  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();

  URL.revokeObjectURL(url);
}

function getUserInputs() {
  return {
    module: moduleInput.value.trim(),
    feature: featureInput.value.trim(),
    prdText: prdInput.value.trim(),
    testPlanText: testPlanInput.value.trim()
  };
}

startBtn.addEventListener("click", async () => {
  const [tab] = await chrome.tabs.query({
    active: true,
    currentWindow: true
  });

  if (!tab || !tab.id) {
    setStatus("No active tab found");
    return;
  }

  const userInputs = getUserInputs();

  chrome.runtime.sendMessage(
    {
      type: "START_RECORDING",
      tabId: tab.id,
      tabUrl: tab.url,
      tabTitle: tab.title,
      module: userInputs.module,
      feature: userInputs.feature,
      prdText: userInputs.prdText,
      testPlanText: userInputs.testPlanText
    },
    (response) => {
      if (response?.success) {
        setStatus("Recording started");
      } else {
        setStatus("Failed to start recording");
      }
    }
  );
});

stopBtn.addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "STOP_RECORDING" }, (response) => {
    if (!response?.success) {
      setStatus("Failed to stop recording");
      return;
    }

    const userInputs = getUserInputs();

    const rawRecording = {
      session: response.session,
      events: response.events
    };

    const processedRecording = processRecording(rawRecording);

    const prd = extractPRD(userInputs.prdText || response.session?.prdText || "");

    const testPlan = extractTestPlan({
      module: userInputs.module || response.session?.module || "",
      feature: userInputs.feature || response.session?.feature || "",
      testPlanText: userInputs.testPlanText || response.session?.testPlanText || ""
    });

    const qwenPayload = buildQwenPayload({
      prd,
      testPlan,
      processedRecording
    });

    const finalOutput = {
      qwenPayload,
      processedRecording,
      rawRecording
    };

    downloadJson("qwen-ready-recording.json", finalOutput);

    setStatus(`Recording stopped. ${response.events.length} events processed.`);
  });
});

clearBtn.addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "CLEAR_RECORDING" }, (response) => {
    if (response?.success) {
      setStatus("Recording cleared");
    }
  });
});

chrome.storage.local.get(["isRecording"], (result) => {
  setStatus(result.isRecording ? "Recording" : "Not recording");
});