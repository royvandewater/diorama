const heading = document.querySelector("h1");
const timer = document.querySelector('[role="timer"]');
const alert = document.querySelector('[role="alert"]');
const activity = document.querySelector(".activity");
const activityList = activity.querySelector("ul");
const codePanel = document.querySelector("section");
const lineCount = codePanel.querySelector("p");
const codeBlock = codePanel.querySelector("pre");
const code = document.createTextNode("");
codeBlock.append(code);

const keepEndInView = (element, change) => {
  const atEnd = element.scrollHeight - element.scrollTop - element.clientHeight < 40;
  change();
  if (atEnd) element.scrollTop = element.scrollHeight;
};

const createActivity = ({ kind, text }) => {
  const item = document.createElement("li");
  if (kind === "note") {
    item.className = "note";
    item.textContent = text;
    return item;
  }
  const target = document.createElement("code");
  target.textContent = text;
  item.append(kind === "read" ? "Read " : "Searched ", target);
  return item;
};

const showLineCount = () => {
  const lines = code.data.split("\n").length;
  lineCount.textContent = lines === 1 ? "1 line" : `${lines} lines`;
};

let headingText = heading.textContent;
const setHeading = (text) => {
  headingText = text;
  heading.textContent = text;
};

let startedAt = performance.now();
const showElapsedTime = () => {
  const seconds = Math.floor((performance.now() - startedAt) / 1000);
  timer.textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
};
const clock = setInterval(showElapsedTime, 250);

const events = new EventSource("/progress");

const handlers = {
  started: ({ elapsedSeconds }) => {
    startedAt = performance.now() - elapsedSeconds * 1000;
    activityList.replaceChildren();
    codePanel.hidden = true;
    setHeading("Claude is starting");
  },
  thinking: () => setHeading("Claude is thinking"),
  activity: (event) => {
    if (event.kind !== "note") setHeading("Claude is reading the project");
    keepEndInView(activity, () => activityList.append(createActivity(event)));
  },
  "code-started": () => {
    setHeading("Claude is writing the scene");
    code.data = "";
    codePanel.hidden = false;
    showLineCount();
  },
  code: ({ text }) => {
    keepEndInView(codeBlock, () => code.appendData(text));
    showLineCount();
  },
  ready: () => {
    events.close();
    window.location.reload();
  },
  failed: ({ reason }) => {
    events.close();
    clearInterval(clock);
    setHeading("The scene could not be generated");
    alert.textContent = `${reason}\nRun diorama again to retry.`;
    alert.hidden = false;
  },
};

events.addEventListener("message", ({ data }) => {
  const event = JSON.parse(data);
  handlers[event.type](event);
});
events.addEventListener("open", () => {
  heading.textContent = headingText;
});
events.addEventListener("error", () => {
  heading.textContent = "Lost contact with diorama";
});
