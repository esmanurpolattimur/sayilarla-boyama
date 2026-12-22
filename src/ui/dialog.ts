/** Basit, erişilebilir diyalog ve bildirim yardımcıları. */
export function showDialog(
  parent: HTMLElement,
  message: string,
  buttons: { label: string; value: string; secondary?: boolean }[],
): Promise<string> {
  return new Promise((resolve) => {
    const ov = document.createElement("div");
    ov.className = "overlay";
    const box = document.createElement("div");
    box.className = "dialog";
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-modal", "true");
    const p = document.createElement("p");
    p.textContent = message;
    const row = document.createElement("div");
    row.className = "row";
    for (const b of buttons) {
      const el = document.createElement("button");
      el.textContent = b.label;
      if (b.secondary) el.className = "secondary";
      el.onclick = () => {
        ov.remove();
        resolve(b.value);
      };
      row.appendChild(el);
    }
    box.append(p, row);
    ov.appendChild(box);
    parent.appendChild(ov);
    (row.lastElementChild as HTMLElement | null)?.focus();
  });
}

export function confirmDialog(parent: HTMLElement, message: string, ok: string): Promise<boolean> {
  return showDialog(parent, message, [
    { label: "Vazgeç", value: "no", secondary: true },
    { label: ok, value: "yes" },
  ]).then((v) => v === "yes");
}

let toastTimer = 0;
export function toast(parent: HTMLElement, text: string, ms = 2400): void {
  parent.querySelector(".toast")?.remove();
  const el = document.createElement("div");
  el.className = "toast";
  el.setAttribute("role", "status");
  el.textContent = text;
  parent.appendChild(el);
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el.remove(), ms);
}

export function downloadBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Tek satırlık metin sorar; vazgeçilirse null. */
export function promptDialog(parent: HTMLElement, message: string, value: string, ok: string): Promise<string | null> {
  return new Promise((resolve) => {
    const ov = document.createElement("div");
    ov.className = "overlay";
    const box = document.createElement("form");
    box.className = "dialog";
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-modal", "true");
    box.innerHTML = `<p></p><input class="text-in" maxlength="60" required/><div class="row">
      <button type="button" class="secondary">Vazgeç</button><button type="submit"></button></div>`;
    box.querySelector("p")!.textContent = message;
    box.querySelector<HTMLButtonElement>("[type=submit]")!.textContent = ok;
    const input = box.querySelector<HTMLInputElement>("input")!;
    input.value = value;
    const close = (v: string | null) => {
      ov.remove();
      resolve(v);
    };
    box.querySelector<HTMLButtonElement>(".secondary")!.onclick = () => close(null);
    box.onsubmit = (e) => {
      e.preventDefault();
      const v = input.value.trim();
      if (v) close(v);
    };
    ov.appendChild(box);
    parent.appendChild(ov);
    input.focus();
    input.select();
  });
}
