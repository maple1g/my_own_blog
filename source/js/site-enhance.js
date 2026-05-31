(function () {
  "use strict";

  function ready(callback) {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", callback, { once: true });
    } else {
      callback();
    }
  }

  function isPostPage() {
    return Boolean(document.querySelector(".post-content .markdown-body"));
  }

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text);
    }

    var input = document.createElement("textarea");
    input.value = text;
    input.setAttribute("readonly", "readonly");
    input.style.position = "fixed";
    input.style.left = "-9999px";
    document.body.appendChild(input);
    input.select();
    document.execCommand("copy");
    document.body.removeChild(input);
    return Promise.resolve();
  }

  function createToolButton(iconClass, label) {
    var button = document.createElement("button");
    button.type = "button";
    button.className = "article-tool-button";
    button.setAttribute("aria-label", label);
    button.title = label;

    var icon = document.createElement("i");
    icon.className = iconClass;
    icon.setAttribute("aria-hidden", "true");
    button.appendChild(icon);

    return button;
  }

  function installArticleTools() {
    if (!isPostPage() || document.querySelector(".article-tools")) {
      return;
    }

    var article = document.querySelector(".post-content");
    var comments = document.getElementById("comments");
    var tools = document.createElement("div");
    tools.className = "article-tools";

    var copyButton = createToolButton("iconfont icon-link", "Copy article link");
    copyButton.addEventListener("click", function () {
      copyText(window.location.href.split("#")[0]).then(function () {
        copyButton.classList.add("is-done");
        copyButton.setAttribute("aria-label", "Copied");
        copyButton.title = "Copied";
        window.setTimeout(function () {
          copyButton.classList.remove("is-done");
          copyButton.setAttribute("aria-label", "Copy article link");
          copyButton.title = "Copy article link";
        }, 1600);
      });
    });
    tools.appendChild(copyButton);

    if (comments) {
      var commentsButton = createToolButton("iconfont icon-comment", "Jump to comments");
      commentsButton.addEventListener("click", function () {
        comments.scrollIntoView({ behavior: "smooth", block: "start" });
      });
      tools.appendChild(commentsButton);
    }

    article.appendChild(tools);
  }

  ready(function () {
    installArticleTools();
  });
})();
