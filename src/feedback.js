let toastTimer;

export function setFormErrors(form, errors = {}, message = '') {
  form.querySelectorAll('.field-error').forEach((element) => {
    element.textContent = '';
  });
  form
    .querySelectorAll('[aria-invalid]')
    .forEach((element) => element.removeAttribute('aria-invalid'));
  for (const [name, text] of Object.entries(errors)) {
    const element = form.elements.namedItem(name);
    element?.setAttribute?.('aria-invalid', 'true');
    const slot = form.querySelector(`#${name}-error`);
    if (slot) slot.textContent = text;
  }
  const alert = form.querySelector('.form-alert');
  alert.textContent = message;
  alert.hidden = !message;
  form.querySelector('[aria-invalid]')?.focus();
}

export function showToast(message) {
  const toast = document.querySelector('.toast-message');
  if (!toast) return;
  clearTimeout(toastTimer);
  toast.textContent = message;
  toast.hidden = false;
  toastTimer = setTimeout(() => {
    toast.hidden = true;
  }, 5000);
}
