document.addEventListener('DOMContentLoaded', () => {
  const nodes = Array.from(document.querySelectorAll('[data-network-node]'));
  const detailTitle = document.querySelector('[data-network-detail-title]');
  const detailDescription = document.querySelector('[data-network-detail-description]');

  nodes.forEach((node) => {
    node.addEventListener('click', () => {
      nodes.forEach((item) => {
        const selected = item === node;
        item.classList.toggle('is-selected', selected);
        item.setAttribute('aria-pressed', String(selected));
      });
      if (detailTitle) detailTitle.textContent = node.dataset.networkTitle || 'Connected provider';
      if (detailDescription) {
        detailDescription.textContent = node.dataset.networkDescription || 'Part of the connected SecondServe care network.';
      }
    });
  });

  const scene = document.querySelector('[data-network-scene]');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const finePointer = window.matchMedia('(pointer: fine)').matches;
  if (!scene || reducedMotion || !finePointer) return;

  scene.addEventListener('pointermove', (event) => {
    const bounds = scene.getBoundingClientRect();
    const horizontalOffset = (event.clientX - bounds.left) / bounds.width - 0.5;
    const verticalOffset = (event.clientY - bounds.top) / bounds.height - 0.5;
    scene.style.setProperty('--network-tilt-x', `${(horizontalOffset * 5).toFixed(2)}deg`);
    scene.style.setProperty('--network-tilt-y', `${(-verticalOffset * 5).toFixed(2)}deg`);
  });

  scene.addEventListener('pointerleave', () => {
    scene.style.setProperty('--network-tilt-x', '0deg');
    scene.style.setProperty('--network-tilt-y', '0deg');
  });
});
