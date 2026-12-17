"use strict";

/* ---------- Settings ---------- */
// One place for the account, notifications, updates and backups. The profile page is only the card friends see.
function updatesPart() {
  const ready = waiting && !updating;
  return `<div class="part"><h2>Updates</h2><div>
    <p>${ready ? "A new version is ready." : `You have version <strong>${esc(APP_VERSION)}</strong>.`}<br><span class="soft">The app updates itself when it opens. You can also check now.</span></p>
    <div class="row tight">${ready ? `<button class="btn" data-do="update">See what's new and update</button>` : `<button class="btn" data-do="check-update">Check for updates</button>`}
      <button class="link" data-do="news">What changed in ${esc(APP_VERSION)}</button></div></div></div>`;
}
function settingsView() {
  return `<section class="settings profile wrap enter">
    <header class="lead"><h1>Settings</h1></header>
    <div class="part"><h2>You</h2><div><p class="soft">Your name, picture and the few words friends see, and how the app looks.</p>
      <div class="row tight"><button class="btn" data-do="edit-profile">Edit profile</button><button class="btn quiet" data-do="settings">Change the look</button></div></div></div>
    ${accountPart()}${signedIn() ? alertsPart() : ""}${updatesPart()}${installPart()}
    <div class="part"><h2>Backup</h2><div><p class="soft">${account() ? "Your goals are in your account. You can keep a copy of your own too." : "Everything is stored on this device only. Save a copy now and then."}</p>
      <div class="row tight"><button class="btn quiet" data-do="export">Save a copy</button><button class="btn quiet" data-do="import">Restore</button></div></div></div>
  </section>`;
}

function passwordSheet() {
  formSheet("Change your password", `
    <div><label for="a-old">Current password</label><input id="a-old" name="old" type="password" autocomplete="current-password" maxlength="72" required></div>
    <div><label for="a-pass">New password</label><input id="a-pass" name="password" type="password" autocomplete="new-password" minlength="8" maxlength="72" placeholder="At least 8 characters" required></div>
    <button type="button" class="link" data-do="forgot" style="justify-self:start">Forgot your current one?</button>`, "Change password", async (data) => {
    const a = account();
    // Signing in again first proves it's really them, not someone who picked up an unlocked phone
    try { keepLogin(await ask("/auth/v1/token?grant_type=password", { email: a.email, password: data.get("old") })); }
    catch (e) { if (e.code === "invalid_credentials") throw plainly("Your current password isn't right."); throw e; }
    await ask("/auth/v1/user", { password: data.get("password") }, await token(), "PUT");
    closeSheet();
    toast("Password changed");
  });
}

const settingsActions = {
  "change-password": passwordSheet,
  "check-update": checkForUpdate,
  news: () => showNews(true),
};
