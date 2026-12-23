import type { Answer } from "./bridge";

/**
 * Runs inside each page of the site before the page's own code. It gives the page `window.InveonApp`, which
 * src/lib/phone-app.ts of the website describes, and sends links to other sites to the phone.
 */
export const pageScript = (platform: string) => `(function () {
  if (window.InveonApp) return;
  var waiting = {}, last = 0;
  function call(name, request) {
    return new Promise(function (resolve, reject) {
      var id = ++last;
      waiting[id] = { resolve: resolve, reject: reject };
      window.ReactNativeWebView.postMessage(JSON.stringify({ id: id, name: name, request: request }));
    });
  }
  Object.defineProperty(window, "__inveonAnswer", { value: function (answer) {
    var call = waiting[answer.id];
    delete waiting[answer.id];
    if (!call) return;
    if (answer.error === undefined) call.resolve(answer.value); else call.reject(new Error(answer.error));
  } });
  Object.defineProperty(window, "InveonApp", { value: Object.freeze({
    platform: ${JSON.stringify(platform)},
    scan: function () { return call("scan"); },
    fingerprint: function (request) { return call("fingerprint", request); },
    notifications: function (request) { return call("notifications", request); },
    print: function (html) { return call("print", { html: html }); },
    openSettings: function () { return call("openSettings"); }
  }) });
  document.addEventListener("click", function (event) {
    var link = event.target instanceof Element && event.target.closest("a[href]");
    if (!link || event.defaultPrevented) return;
    var isOurs = link.origin === location.origin;
    if (isOurs && link.target !== "_blank") return;
    event.preventDefault();
    event.stopPropagation();
    if (isOurs) location.assign(link.href); else call("open", { url: link.href });
  }, true);
})(); true;`;

export const answerScript = (answer: Answer) =>
  // A line separator is allowed in JSON but would end a line of script.
  `window.__inveonAnswer(${JSON.stringify(answer).replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029")}); true;`;

/** Fetches a file with the person's own sign-in, and hands it to the app. For iPhones, which do not save files themselves. */
export const fetchFileScript = (url: string) => `(async function () {
  var response = await fetch(${JSON.stringify(url)});
  if (!response.ok) return;
  var found = /filename\\*=UTF-8''([^;]+)/.exec(response.headers.get("Content-Disposition") || "");
  var plain = /filename="([^"]+)"/.exec(response.headers.get("Content-Disposition") || "");
  var name = found ? decodeURIComponent(found[1]) : plain ? plain[1] : "file";
  var reader = new FileReader();
  var blob = await response.blob();
  reader.onload = function () {
    window.ReactNativeWebView.postMessage(JSON.stringify({ id: 0, name: "file", request: { name: name, data: String(reader.result).split(",")[1] } }));
  };
  reader.readAsDataURL(blob);
})(); true;`;
