function generateId(prefix) {
  return prefix + "_" + Date.now() + "_" + Math.random().toString(36).slice(2);
}

function safeText(text, limit = 200) {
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

function getPageInfo() {
  return {
    url: window.location.href,
    path: window.location.pathname,
    title: document.title
  };
}

function getElementText(element) {
  if (!element) return "";

  if (["INPUT", "TEXTAREA", "SELECT"].includes(element.tagName)) {
    return "";
  }

  const text = element.innerText || element.textContent || "";
  const masked = maskPII(text);

  if (window.location.href.includes("accounts.google.com") && masked.includes("[EMAIL]")) {
    return "Google account option";
  }

  return safeText(masked, 150);
}

function getElementLabel(element) {
  if (!element) return "";

  if (element.labels && element.labels.length > 0) {
    return safeText(maskPII(element.labels[0].innerText), 120);
  }

  const ariaLabel = element.getAttribute("aria-label");
  if (ariaLabel) return safeText(maskPII(ariaLabel), 120);

  const placeholder = element.getAttribute("placeholder");
  if (placeholder) return safeText(maskPII(placeholder), 120);

  const name = element.getAttribute("name");
  if (name) return safeText(maskPII(name), 120);

  return "";
}

function getSelector(element) {
  if (!element) return "";

  const tag = element.tagName.toLowerCase();

  if (element.id) {
    return "#" + element.id;
  }

  const name = element.getAttribute("name");
  if (name) {
    return `${tag}[name="${name}"]`;
  }

  const dataTestId =
    element.getAttribute("data-testid") ||
    element.getAttribute("data-test") ||
    element.getAttribute("data-cy");

  if (dataTestId) {
    return `${tag}[data-testid="${dataTestId}"]`;
  }

  const className =
    typeof element.className === "string"
      ? element.className.trim()
      : "";

  if (className) {
    const classSelector = className
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 3)
      .join(".");

    if (classSelector) {
      return `${tag}.${classSelector}`;
    }
  }

  return tag;
}

function getSection(element) {
  if (!element) return "";

  const container = element.closest(
    "form, section, main, aside, nav, header, footer, article, dialog, [role='dialog'], [role='form'], [aria-label]"
  );

  if (!container) return "";

  const heading = container.querySelector("h1, h2, h3, h4, legend");

  if (heading) {
    return safeText(maskPII(heading.innerText), 100);
  }

  const ariaLabel = container.getAttribute("aria-label");
  if (ariaLabel) {
    return safeText(maskPII(ariaLabel), 100);
  }

  const id = container.getAttribute("id");
  if (id) {
    return safeText(maskPII(id), 100);
  }

  const className =
    typeof container.className === "string"
      ? container.className
      : "";

  return safeText(maskPII(className), 100);
}

function getNearbyText(element) {
  if (!element) return "";

  const container = element.closest(
    "form, section, main, article, dialog, [role='dialog'], div"
  );

  if (!container) return "";

  const text = maskPII(container.innerText || "");

  if (window.location.href.includes("accounts.google.com") && text.includes("[EMAIL]")) {
    return "Google account chooser with Google account option";
  }

  return safeText(text, 350);
}

function getTargetInfo(element) {
  if (!element) return null;

  return {
    tag: element.tagName.toLowerCase(),
    text: getElementText(element),
    label: getElementLabel(element),
    selector: getSelector(element),
    role: element.getAttribute("role") || "",
    ariaLabel: safeText(maskPII(element.getAttribute("aria-label") || ""), 100),
    placeholder: safeText(maskPII(element.getAttribute("placeholder") || ""), 100),
    inputType: element.getAttribute("type") || "",
    section: getSection(element),
    nearbyText: getNearbyText(element)
  };
}

function maskValue(element) {
  if (!element) return "[VALUE]";

  const tag = element.tagName;
  const type = (element.getAttribute("type") || "").toLowerCase();

  if (tag === "SELECT") {
    return safeText(maskPII(element.options[element.selectedIndex]?.text || "[SELECTED]"));
  }

  if (type === "password") return "[PASSWORD]";
  if (type === "email") return "[EMAIL]";
  if (type === "tel") return "[PHONE]";
  if (type === "number") return "[NUMBER]";
  if (type === "date") return "[DATE]";
  if (type === "file") return "[FILE]";

  return "[TEXT]";
}

function logEvent(eventType, target, data = {}) {
  const event = {
    eventId: generateId("event"),
    eventType,
    timestamp: new Date().toISOString(),
    page: getPageInfo(),
    target: target ? getTargetInfo(target) : null,
    data
  };

  chrome.runtime.sendMessage({
    type: "LOG_EVENT",
    event
  });
}

function isRecordableElement(element) {
  if (!element) return false;

  return Boolean(
    element.closest(
      "button, a, input, textarea, select, [role='button'], [role='link'], [role='checkbox'], [role='radio'], [contenteditable='true']"
    )
  );
}

document.addEventListener(
  "click",
  (e) => {
    const target = e.target.closest(
      "button, a, input, textarea, select, [role='button'], [role='link'], [role='checkbox'], [role='radio'], [contenteditable='true']"
    );

    if (!target) return;

    logEvent("click", target, {
      action: "click"
    });
  },
  true
);

document.addEventListener(
  "change",
  (e) => {
    const target = e.target;

    if (!["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;

    logEvent("input", target, {
      action: "change",
      value: maskValue(target),
      masked: true
    });
  },
  true
);

document.addEventListener(
  "keydown",
  (e) => {
    if (e.key !== "Enter") return;

    const target = e.target;

    if (!isRecordableElement(target)) return;

    logEvent("keyboard", target, {
      action: "press_key",
      key: "Enter"
    });
  },
  true
);

logEvent("navigation", null, {
  action: "page_load",
  url: window.location.href
});

let lastUrl = window.location.href;

function logUrlChange() {
  const currentUrl = window.location.href;

  if (currentUrl === lastUrl) return;

  const fromUrl = lastUrl;
  lastUrl = currentUrl;

  logEvent("navigation", null, {
    action: "route_change",
    fromUrl,
    toUrl: currentUrl
  });
}

const originalPushState = history.pushState;
history.pushState = function () {
  originalPushState.apply(this, arguments);
  setTimeout(logUrlChange, 0);
};

const originalReplaceState = history.replaceState;
history.replaceState = function () {
  originalReplaceState.apply(this, arguments);
  setTimeout(logUrlChange, 0);
};

window.addEventListener("popstate", () => {
  setTimeout(logUrlChange, 0);
});