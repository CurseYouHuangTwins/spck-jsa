import "./config.js";
import { getSafeRedirectUrl, saveAuthSession } from "./auth.js";
import { ICECAT_PROXY_URL } from "./config.js";

const loginUrl = new URL("/api/login", ICECAT_PROXY_URL);
const form = document.getElementById("login-form");
const usernameInput = document.getElementById("user");
const passwordInput = document.getElementById("password");
const togglePasswordBtn = document.getElementById("toggle-password");
const errorPopup = document.getElementById("error_popup");
const submitButton = form.querySelector('button[type="submit"]');
const registerLink = document.getElementById("register-link");

if (registerLink && window.location.search) {
  registerLink.href = `register.html${window.location.search}`;
}

togglePasswordBtn?.addEventListener("click", () => {
  const showing = passwordInput.type === "text";
  passwordInput.type = showing ? "password" : "text";
  togglePasswordBtn.textContent = showing ? "Show" : "Hide";
  togglePasswordBtn.setAttribute("aria-label", showing ? "Show password" : "Hide password");
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  errorPopup.textContent = "";
  errorPopup.classList.remove("is-success");
  submitButton.disabled = true;
  submitButton.textContent = "Signing in...";

  try {
    const response = await fetch(loginUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: usernameInput.value.trim(),
        password: passwordInput.value,
      }),
    });
    const result = await response.json();

    if (!response.ok) {
      errorPopup.textContent =
        result.error || "Incorrect username or password.";
      return;
    }

    if (result.authenticated !== true || !result.user) {
      throw new Error("The login service returned an invalid response.");
    }

    saveAuthSession(result.user);
    errorPopup.classList.add("is-success");
    errorPopup.textContent = "Signed in! Redirecting...";
    window.location.assign(getSafeRedirectUrl("index.html"));
  } catch {
    errorPopup.textContent =
      "Could not complete login. Check your connection and try again.";
  } finally {
    submitButton.disabled = false;
    submitButton.textContent = "Log in";
  }
});
