const button = document.querySelector<HTMLButtonElement>("#theme")!;
function apply(dark: boolean) {
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  button.textContent = dark ? "☀ Light" : "☾ Dark";
  button.setAttribute(
    "aria-label",
    `Switch to ${dark ? "light" : "dark"} mode`,
  );
}
const saved = localStorage.getItem("gim-theme");
apply(
  saved ? saved === "dark" : matchMedia("(prefers-color-scheme: dark)").matches,
);
button.onclick = () => {
  apply(document.documentElement.dataset.theme !== "dark");
  localStorage.setItem("gim-theme", document.documentElement.dataset.theme!);
  window.dispatchEvent(new Event("themechange"));
};
