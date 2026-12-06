import { ICECAT_PROXY_URL } from "./config.js";

const loginUrl = new URL("/api/login", ICECAT_PROXY_URL);
const form = document.getElementById("login-form");
const usernameInput = document.getElementById("user");
const passwordInput = document.getElementById("password");
const errorPopup = document.getElementById("error_popup");
const submitButton = form.querySelector('button[type="submit"]');

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  errorPopup.textContent = "";
  submitButton.disabled = true;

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

    localStorage.setItem("currentUser", JSON.stringify(result.user));
    window.location.assign("index.html");
  } catch {
    errorPopup.textContent =
      "Could not complete login. Check your connection and try again.";
  } finally {
    submitButton.disabled = false;
  }
});
