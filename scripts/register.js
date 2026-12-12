import "./config.js";
import { getSafeRedirectUrl, saveAuthSession } from "./auth.js";
import { ICECAT_PROXY_URL } from "./config.js";

const registerUrl = new URL("/api/register", ICECAT_PROXY_URL);
const form = document.getElementById("register-form");
const usernameInput = document.getElementById("reg-user");
const passwordInput = document.getElementById("reg-password");
const confirmInput = document.getElementById("reg-confirm");
const togglePasswordBtn = document.getElementById("toggle-reg-password");
const statusBox = document.getElementById("register_status");
const submitButton = form.querySelector('button[type="submit"]');
const loginLink = document.getElementById("login-link");

if (loginLink && window.location.search) {
  loginLink.href = `login.html${window.location.search}`;
}

togglePasswordBtn?.addEventListener("click", () => {
  const showing = passwordInput.type === "text";
  passwordInput.type = showing ? "password" : "text";
  togglePasswordBtn.textContent = showing ? "Show" : "Hide";
  togglePasswordBtn.setAttribute("aria-label", showing ? "Show password" : "Hide password");
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  statusBox.textContent = "";
  statusBox.classList.remove("is-success");

  const username = usernameInput.value.trim();
  const password = passwordInput.value;
  const confirmPassword = confirmInput.value;

  if (username.length < 3) {
    statusBox.textContent = "Username must be at least 3 characters long.";
    return;
  }
  if (password.length < 4) {
    statusBox.textContent = "Password must be at least 4 characters long.";
    return;
  }
  if (password !== confirmPassword) {
    statusBox.textContent = "Passwords do not match.";
    return;
  }

  submitButton.disabled = true;
  submitButton.textContent = "Creating account...";

  try {
    const response = await fetch(registerUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    });

    const result = await response.json().catch(() => null);
    if (!response.ok) {
      if (response.status === 404 || response.status === 405) {
        statusBox.textContent =
          "Registration endpoint (/api/register) is not enabled on the Worker yet. Redeploy the updated Worker code.";
      } else {
        statusBox.textContent = result?.error || `Registration failed (${response.status}).`;
      }
      return;
    }

    if (result?.authenticated !== true || !result?.user) {
      throw new Error("The registration service returned an invalid response.");
    }

    saveAuthSession(result.user);
    statusBox.classList.add("is-success");
    statusBox.textContent = "Account created! Redirecting...";
    window.location.assign(getSafeRedirectUrl("index.html"));
  } catch {
    statusBox.textContent =
      "Could not complete registration. Check your connection and try again.";
  } finally {
    submitButton.disabled = false;
    submitButton.textContent = "Create account";
  }
});
