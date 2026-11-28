const text = (value) => (typeof value === "string" ? value.trim() : "");

const PHONE_ALIAS_DOMAIN = "unitysub.app";

export function normalizePhoneNumber(value) {
  let phone = text(value).replace(/[\s().-]/g, "");
  if (phone.startsWith("00")) phone = `+${phone.slice(2)}`;
  if (/^234\d{10}$/.test(phone)) phone = `+${phone}`;
  if (/^0\d{10}$/.test(phone)) phone = `+234${phone.slice(1)}`;
  if (/^\d{10}$/.test(phone)) phone = `+234${phone}`;
  return /^\+[1-9]\d{7,14}$/.test(phone) ? phone : "";
}

export function phoneToAuthEmail(value) {
  const normalized = normalizePhoneNumber(value);
  if (!normalized) return "";
  return `phone.${normalized.slice(1)}@${PHONE_ALIAS_DOMAIN}`;
}

export function isPhoneAliasEmail(value) {
  return /^phone\.[1-9]\d{7,14}@unitysub\.app$/i.test(text(value));
}

export function createProfileRecord(input) {
  const displayName = text(input.displayName || input.name).slice(0, 100);
  const rawEmail = text(input.email).toLowerCase().slice(0, 254);
  const genderValue = text(input.gender);
  const gender = genderValue === "Male" || genderValue === "Female" ? genderValue : "";
  return {
    displayName,
    email: isPhoneAliasEmail(rawEmail) ? "" : rawEmail,
    address: text(input.address).slice(0, 300),
    state: text(input.state).slice(0, 100),
    dateOfBirth: text(input.dateOfBirth || input.dob).slice(0, 32),
    gender,
    phoneNumber: normalizePhoneNumber(input.phoneNumber),
    nickname: text(input.nickname).slice(0, 24) || displayName.slice(0, 24),
  };
}

export const PROFILE_STORAGE_ENTRIES = Object.freeze([
  ["unitysub-profile-full-name", "displayName"],
  ["unitysub-profile-identity", "email"],
  ["unitysub-profile-phone", "phoneNumber"],
  ["unitysub-profile-address", "address"],
  ["unitysub-profile-state", "state"],
  ["unitysub-profile-dob", "dateOfBirth"],
  ["unitysub-profile-gender", "gender"],
  ["unitysub-profile-nickname", "nickname"],
]);

export const PREFERENCE_STORAGE_FIELDS = Object.freeze({
  "unitysub-dark-mode": "darkMode",
  "unitysub-auto-logout": "autoLogout",
  "unitysub-login-fingerprint": "loginFingerprint",
  "unitysub-security-login-alerts": "loginAlerts",
  "unitysub-security-transaction-alerts": "transactionAlerts",
});
