/* Customer interface shortcuts use the existing navigation controls. */
document.querySelectorAll('[data-shortcut]').forEach(button => {
  button.addEventListener('click', () => {
    const destination = button.dataset.shortcut;
    const control = destination === 'labs'
      ? document.getElementById('labsNavBtn')
      : document.querySelector('.bottomNav button[data-view="' + destination + '"]');
    if (control) control.click();
  });
});
