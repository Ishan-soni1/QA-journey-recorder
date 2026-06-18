function safeText(text, limit = 300) {
  if (!text) return "";

  return String(text)
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, limit);
}

function maskPII(text) {
  if (!text) return "";

  return String(text)
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[EMAIL]")
    .replace(/\b\d{10,}\b/g, "[NUMBER]")
    .replace(/\s+/g, " ")
    .trim();
}

function cleanUrl(rawUrl) {
  if (!rawUrl) return "";

  try {
    const url = new URL(rawUrl);

    if (url.hostname.includes("accounts.google.com")) {
      return "accounts.google.com" + url.pathname;
    }

    return url.pathname || "/";
  } catch {
    return rawUrl;
  }
}

function addUnique(arr, value) {
  const cleaned = safeText(maskPII(value));

  if (!cleaned) return;

  if (!arr.includes(cleaned)) {
    arr.push(cleaned);
  }
}

function pushJourney(journey, value) {
  const cleaned = safeText(maskPII(value), 250);

  if (!cleaned) return;

  const last = journey[journey.length - 1];

  if (last !== cleaned) {
    journey.push(cleaned);
  }
}

function splitLines(text) {
  if (!text) return [];

  return text
    .split(/\n|•|- /)
    .map((line) => safeText(line))
    .filter(Boolean);
}

function getPageName(page) {
  if (!page) return "";

  const title = safeText(page.title);

  if (title) return title;

  return cleanUrl(page.url || page.path || "");
}

function getTargetRawText(target) {
  if (!target) return "";

  return (
    target.text ||
    target.label ||
    target.ariaLabel ||
    target.placeholder ||
    target.selector ||
    target.tag ||
    ""
  );
}

function getTargetName(target, page) {
  if (!target) return "";

  const rawText = maskPII(getTargetRawText(target));
  const nearbyText = maskPII(target.nearbyText || "");
  const pageUrl = page?.url || "";

  if (pageUrl.includes("accounts.google.com")) {
    if (
      rawText.includes("[EMAIL]") ||
      nearbyText.includes("[EMAIL]") ||
      rawText.toLowerCase().includes("google account") ||
      nearbyText.toLowerCase().includes("google account")
    ) {
      return "Google account option";
    }
  }

  if (rawText.length > 80) {
    return safeText(rawText, 80);
  }

  return safeText(rawText);
}

function extractKnownUIElements(text, uiElements) {
  const cleanText = maskPII(text || "").toLowerCase();

  const knownElements = [
    "Enter",
    "Register",
    "Handle/Email",
    "Password",
    "Remember me",
    "Forgot your password",
    "Gmail",
    "Login",
    "Google account option"
  ];

  for (const element of knownElements) {
    if (cleanText.includes(element.toLowerCase())) {
      addUnique(uiElements, element);
    }
  }
}

function shouldKeepNetworkEvent(event) {
  if (event.eventType !== "network") return false;

  const data = event.data || {};

  if (!data.url && !data.path) return false;

  const path = data.path || data.url || "";

  const noisyPaths = [
    "/accounts/CheckConnection",
    "/ExpireGapsSession",
    "/browserinfo",
    "/favicon",
    "/collect",
    "/analytics"
  ];

  for (const noisyPath of noisyPaths) {
    if (path.includes(noisyPath)) {
      return false;
    }
  }

  const allowedTypes = [
    "main_frame",
    "xmlhttprequest",
    "fetch"
  ];

  if (data.resourceType && !allowedTypes.includes(data.resourceType)) {
    return false;
  }

  return true;
}

function classifyNetworkType(networkPath) {
  if (!networkPath) return "unknown";

  if (networkPath.includes("accounts.google.com")) {
    return "oauth";
  }

  if (networkPath.includes("/enter") || networkPath.includes("/login")) {
    return "authentication";
  }

  if (networkPath.includes("/data/update-online")) {
    return "post_login_app_request";
  }

  return "application_request";
}

function detectObservedResults(processed) {
  const journeyText = processed.journey.join(" ").toLowerCase();
  const navigationText = processed.navigation.join(" ").toLowerCase();

  if (
    journeyText.includes("google oauth") ||
    navigationText.includes("accounts.google.com")
  ) {
    addUnique(
      processed.observed_result,
      "Google OAuth flow was opened successfully"
    );
  }

  if (
    navigationText.includes("/profile") &&
    navigationText.includes("accounts.google.com")
  ) {
    addUnique(
      processed.observed_result,
      "User returned to the application after Google OAuth flow"
    );
  }
}

function detectMissingInformation(processed) {
  const journeyText = processed.journey.join(" ").toLowerCase();

  if (
    !journeyText.includes("logout") &&
    !journeyText.includes("logged in") &&
    !journeyText.includes("profile menu")
  ) {
    addUnique(
      processed.missing_information,
      "Final logged-in indicator was not clearly captured, such as logout button, username, or profile menu"
    );
  }
}

function processRecording(rawRecording) {
  const events = rawRecording.events || [];

  const processed = {
    journey: [],
    ui_elements: [],
    navigation: [],
    network: [],
    observed_result: [],
    missing_information: []
  };

  for (const event of events) {
    const eventType = event.eventType;
    const page = event.page || {};
    const target = event.target || {};
    const data = event.data || {};

    if (eventType === "navigation") {
      const pageName = getPageName(page);
      const cleanedPath = cleanUrl(data.url || page.url || page.path);

      if (cleanedPath) {
        addUnique(processed.navigation, cleanedPath);
      }

      if (pageName) {
        pushJourney(processed.journey, `Opened ${pageName}`);
      }

      continue;
    }

    if (eventType === "click") {
      const targetName = getTargetName(target, page);

      if (targetName) {
        addUnique(processed.ui_elements, targetName);
        pushJourney(processed.journey, `Clicked ${targetName}`);
      }

      if (target.nearbyText) {
        extractKnownUIElements(target.nearbyText, processed.ui_elements);
      }

      continue;
    }

    if (eventType === "input") {
      const targetName = getTargetName(target, page);

      if (targetName) {
        addUnique(processed.ui_elements, targetName);
        pushJourney(processed.journey, `Entered value in ${targetName}`);
      }

      if (target.nearbyText) {
        extractKnownUIElements(target.nearbyText, processed.ui_elements);
      }

      continue;
    }

    if (eventType === "keyboard") {
      const targetName = getTargetName(target, page);

      if (targetName) {
        addUnique(processed.ui_elements, targetName);
      }

      if (data.key) {
        pushJourney(processed.journey, `Pressed ${data.key}`);
      }

      continue;
    }

    if (eventType === "network") {
      if (!shouldKeepNetworkEvent(event)) continue;

      const cleanedNetworkPath = cleanUrl(data.url || data.path);

      processed.network.push({
        method: data.method || "",
        path: cleanedNetworkPath,
        statusCode: data.statusCode || null,
        resourceType: data.resourceType || "",
        type: classifyNetworkType(cleanedNetworkPath)
      });

      if (cleanedNetworkPath.includes("accounts.google.com")) {
        pushJourney(processed.journey, "Google OAuth flow was opened");
      }

      continue;
    }
  }

  detectObservedResults(processed);
  detectMissingInformation(processed);

  return processed;
}

function extractPRD(prdText) {
  const lines = splitLines(prdText);

  const prd = {
    raw_text: prdText || "",
    business_rules: [],
    acceptance_criteria: [],
    edge_cases: [],
    security_notes: [],
    session_rules: []
  };

  for (const line of lines) {
    const lower = line.toLowerCase();

    if (
      lower.includes("acceptance") ||
      lower.includes("should") ||
      lower.includes("must")
    ) {
      addUnique(prd.acceptance_criteria, line);
    }

    if (
      lower.includes("rule") ||
      lower.includes("allow") ||
      lower.includes("able to")
    ) {
      addUnique(prd.business_rules, line);
    }

    if (
      lower.includes("invalid") ||
      lower.includes("error") ||
      lower.includes("edge")
    ) {
      addUnique(prd.edge_cases, line);
    }

    if (
      lower.includes("security") ||
      lower.includes("token") ||
      lower.includes("oauth") ||
      lower.includes("password")
    ) {
      addUnique(prd.security_notes, line);
    }

    if (
      lower.includes("session") ||
      lower.includes("remember me") ||
      lower.includes("logout")
    ) {
      addUnique(prd.session_rules, line);
    }
  }

  return prd;
}

function extractTestPlan({ module, feature, testPlanText }) {
  const lines = splitLines(testPlanText);

  const testPlan = {
    module: module || "",
    feature: feature || "",
    raw_text: testPlanText || "",
    requirements: [],
    test_categories_requested: []
  };

  const categories = [
    "positive",
    "negative",
    "validation",
    "security",
    "session",
    "oauth",
    "usability"
  ];

  for (const line of lines) {
    addUnique(testPlan.requirements, line);

    const lower = line.toLowerCase();

    for (const category of categories) {
      if (lower.includes(category)) {
        addUnique(testPlan.test_categories_requested, category);
      }
    }
  }

  return testPlan;
}

function buildQwenPrompt() {
  return `
You are a Senior QA Engineer.

Inputs:
1. PRD
2. Test Plan
3. Processed User Journey
4. Observed UI Elements
5. Navigation Flow
6. Network Observations

Tasks:
1. Summarize the actual recorded user journey.
2. Generate test scenarios.
3. Generate detailed manual QA test cases.
4. Classify each test case as one of:
   - recording_observed
   - ui_inferred
   - test_plan_inferred
5. Generate positive, negative, validation, security, session, OAuth, and usability test cases where applicable.
6. Detect whether each test case is a good automation candidate.

Rules:
- Never invent UI elements not present in PRD, Test Plan, Processed User Journey, or Observed UI Elements.
- Use recording_observed only when the flow was directly seen in the recording.
- Use ui_inferred when the UI element was observed but the full test flow was not performed.
- Use test_plan_inferred when the case comes from PRD or Test Plan but was not observed in recording.
- Do not include raw event IDs.
- Do not include long query parameters.
- Do not include sensitive values.
- If final success is not clearly visible, mention it in missingInformation.
- Return valid JSON only.

Return JSON in this exact structure:
{
  "journeySummary": [],
  "testScenarios": [
    {
      "title": "",
      "source": "recording_observed | ui_inferred | test_plan_inferred"
    }
  ],
  "testCases": [
    {
      "id": "",
      "title": "",
      "module": "",
      "feature": "",
      "category": "positive | negative | validation | security | session | oauth | usability",
      "source": "recording_observed | ui_inferred | test_plan_inferred",
      "priority": "High | Medium | Low",
      "preconditions": [],
      "steps": [],
      "expectedResults": [],
      "automationCandidate": true,
      "automationReason": "",
      "recordingEvidence": []
    }
  ],
  "missingInformation": []
}
`.trim();
}

function buildQwenPayload({ prd, testPlan, processedRecording }) {
  return {
    prompt: buildQwenPrompt(),

    inputs: {
      prd,
      test_plan: testPlan,

      processed_user_journey: {
        journey: processedRecording.journey,
        observed_result: processedRecording.observed_result,
        missing_information: processedRecording.missing_information
      },

      observed_ui_elements: processedRecording.ui_elements,

      navigation: processedRecording.navigation,

      network_observations: processedRecording.network
    }
  };
}