// Storage key used in browser localStorage
const STORAGE_KEY = "myCards_data_v1";

// Long-press duration before drag mode activates (ms)
const LONG_PRESS_MS = 250;
// Movement threshold before long-press is canceled (px)
const SCROLL_CANCEL_THRESHOLD_PX = 8;

// Application state
let cards = [];
let html5QrScanner = null;

// Drag-and-drop state
let dragState = null;
let suppressNextCardClick = false;
let previousBodyOverflow = "";
const activeGhosts = new Set();

// DOM Elements
const walletStack = document.getElementById("walletStack");
const emptyState = document.getElementById("emptyState");
const addCardBtn = document.getElementById("addCardBtn");
const exportBtn = document.getElementById("exportBtn");
const importBtn = document.getElementById("importBtn");
const importFileInput = document.getElementById("importFileInput");
const infoBtn = document.getElementById("infoBtn");
const infoModal = document.getElementById("infoModal");

// Viewer Modal Elements
const barcodeModal = document.getElementById("barcodeModal");
const viewerCardHeader = document.getElementById("viewerCardHeader");
const viewerStoreName = document.getElementById("viewerStoreName");
const viewerCardCode = document.getElementById("viewerCardCode");

// Form & Scanner Modal Elements
const formModal = document.getElementById("formModal");
const formTitle = document.getElementById("formTitle");
const cardForm = document.getElementById("cardForm");
const cardIdInput = document.getElementById("cardId");
const storeNameInput = document.getElementById("storeName");
const cardCodeInput = document.getElementById("cardCode");
const cardColorInput = document.getElementById("cardColor");
const deleteCardBtn = document.getElementById("deleteCardBtn");
const scanBtn = document.getElementById("scanBtn");
const stopScanBtn = document.getElementById("stopScanBtn");
const scannerContainer = document.getElementById("scannerContainer");

/**
 * Load cards from localStorage on startup
 */
function loadCards() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    cards = raw ? JSON.parse(raw) : [];
  } catch (err) {
    console.error("Failed to parse saved cards:", err);
    cards = [];
  }
}

/**
 * Persist current cards array to localStorage
 */
function saveCards() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(cards));
}

/**
 * Validate EAN-13 checksum digit
 */
function isValidEan13(code) {
  if (!/^\d{13}$/.test(code)) return false;
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    sum += parseInt(code[i], 10) * (i % 2 === 0 ? 1 : 3);
  }
  const checkDigit = (10 - (sum % 10)) % 10;
  return checkDigit === parseInt(code[12], 10);
}

/**
 * Restore leading zero if scanner stripped it from an EAN-13 code
 */
function normalizeScannedCode(rawText) {
  const cleaned = rawText.trim();
  if (/^\d{12}$/.test(cleaned) && isValidEan13("0" + cleaned)) {
    return "0" + cleaned;
  }
  return cleaned;
}

/**
 * Lock page scrolling while drag mode is active
 */
function lockPageScroll() {
  if (!dragState || dragState.scrollLocked) return;
  previousBodyOverflow = document.body.style.overflow;
  document.body.style.overflow = "hidden";
  dragState.scrollLocked = true;
}

/**
 * Restore page scrolling when drag mode ends or is canceled
 */
function unlockPageScroll() {
  if (!dragState || !dragState.scrollLocked) return;
  document.body.style.overflow = previousBodyOverflow;
  dragState.scrollLocked = false;
}

/**
 * Clear pending long-press timer if still active
 */
function clearLongPressTimer(state) {
  if (state && state.longPressTimer) {
    clearTimeout(state.longPressTimer);
    state.longPressTimer = null;
  }
}

/**
 * Safely and idempotently remove a floating ghost card from the DOM
 */
function destroyGhost(ghostObj) {
  if (!ghostObj) return;
  if (ghostObj.cleanupTimer) {
    clearTimeout(ghostObj.cleanupTimer);
    ghostObj.cleanupTimer = null;
  }
  if (ghostObj.onTransitionEnd && ghostObj.el) {
    ghostObj.el.removeEventListener("transitionend", ghostObj.onTransitionEnd);
  }
  if (ghostObj.el && ghostObj.el.parentNode) {
    ghostObj.el.parentNode.removeChild(ghostObj.el);
  }
  activeGhosts.delete(ghostObj);
}

/**
 * Remove any orphan ghost cards remaining in the DOM
 */
function cleanupOrphanGhosts() {
  activeGhosts.forEach((g) => destroyGhost(g));
  document.querySelectorAll(".loyalty-card-ghost").forEach((el) => el.remove());
}

/**
 * Reorder cards array by moving item from fromIndex to toIndex
 */
function reorderCards(fromIndex, toIndex) {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= cards.length ||
    toIndex >= cards.length
  ) {
    return;
  }

  const [movedCard] = cards.splice(fromIndex, 1);
  cards.splice(toIndex, 0, movedCard);
  saveCards();
}

/**
 * Update z-index values according to current cards order
 */
function syncCardZIndexes() {
  const cardEls = walletStack.querySelectorAll(".loyalty-card");
  cardEls.forEach((el, idx) => {
    el.style.zIndex = idx + 1;
  });
}

/**
 * Compute target index in both directions (up and down) based on dragged card center Y
 */
function computeTargetIndex(dragCenterY, currentIndex) {
  const cardEls = Array.from(walletStack.querySelectorAll(".loyalty-card"));
  if (cardEls.length <= 1) return currentIndex;

  let bestIndex = currentIndex;

  for (let i = 0; i < cardEls.length; i++) {
    if (i === currentIndex) continue;

    const rect = cardEls[i].getBoundingClientRect();
    const otherCenterY = rect.top + rect.height / 2;

    if (i > currentIndex && dragCenterY > otherCenterY + 10) {
      bestIndex = Math.max(bestIndex, i);
    } else if (i < currentIndex && dragCenterY < otherCenterY - 10) {
      bestIndex = Math.min(bestIndex, i);
    }
  }

  return bestIndex;
}

/**
 * Create a floating ghost card that follows pointer movement without DOM reflow jumps
 */
function createFloatingCard(sourceCardEl, rect, offsetX, offsetY) {
  cleanupOrphanGhosts();

  const ghost = sourceCardEl.cloneNode(true);
  ghost.classList.remove("loyalty-card", "drag-placeholder");
  ghost.classList.add("loyalty-card-ghost");

  ghost.style.width = `${rect.width}px`;
  ghost.style.height = `${rect.height}px`;
  ghost.style.left = `${rect.left}px`;
  ghost.style.top = `${rect.top}px`;
  ghost.style.zIndex = 999;

  const dots = ghost.querySelector(".menu-dots-btn");
  if (dots) dots.remove();

  document.body.appendChild(ghost);

  const ghostObj = {
    el: ghost,
    baseLeft: rect.left,
    baseTop: rect.top,
    height: rect.height,
    offsetX,
    offsetY,
    cleanupTimer: null,
    onTransitionEnd: null
  };

  activeGhosts.add(ghostObj);
  return ghostObj;
}

/**
 * Activate drag mode after long-press succeeds
 */
function activateDragMode(state) {
  if (!state || state.isDragging) return;

  state.isDragging = true;
  suppressNextCardClick = true;

  try {
    state.sourceEl.setPointerCapture(state.pointerId);
  } catch (_) {
    // Ignore if pointer capture is not supported/available
  }

  lockPageScroll();
  state.sourceEl.classList.add("drag-placeholder");

  state.ghost = createFloatingCard(
    state.sourceEl,
    state.rect,
    state.startX - state.rect.left,
    state.startY - state.rect.top
  );

  // Apply immediate subtle lift using latest pointer coordinates
  const deltaX = state.lastX - state.startX;
  const deltaY = state.lastY - state.startY;
  const clampedDx = Math.max(-24, Math.min(24, deltaX * 0.35));
  state.ghost.el.style.transform = `translate3d(${clampedDx}px, ${deltaY}px, 0) scale(1.03) rotate(${clampedDx * 0.04}deg)`;
}

/**
 * Prepare pointer gesture; drag starts only after long-press timer fires
 */
function handleCardPointerDown(event, cardEl, cardId) {
  if (event.target.closest(".menu-dots-btn")) return;
  if (event.pointerType === "mouse" && event.button !== 0) return;

  const startIndex = cards.findIndex((c) => c.id === cardId);
  if (startIndex === -1) return;

  // If a previous drag state somehow remained, clean it up first
  if (dragState) {
    clearLongPressTimer(dragState);
    unlockPageScroll();
    dragState = null;
  }

  const rect = cardEl.getBoundingClientRect();
  const state = {
    pointerId: event.pointerId,
    cardId,
    sourceEl: cardEl,
    rect,
    startX: event.clientX,
    startY: event.clientY,
    lastX: event.clientX,
    lastY: event.clientY,
    currentIndex: startIndex,
    isDragging: false,
    scrollLocked: false,
    ghost: null,
    longPressTimer: null
  };

  state.longPressTimer = setTimeout(() => {
    if (dragState === state) {
      activateDragMode(state);
    }
  }, LONG_PRESS_MS);

  dragState = state;
}

/**
 * Cancel pending long-press if user moves/scrolls before timer expires;
 * otherwise update floating card position and reorder stack slots
 */
function handleCardPointerMove(event) {
  if (!dragState || event.pointerId !== dragState.pointerId) return;

  dragState.lastX = event.clientX;
  dragState.lastY = event.clientY;

  const deltaX = event.clientX - dragState.startX;
  const deltaY = event.clientY - dragState.startY;

  if (!dragState.isDragging) {
    const distance = Math.hypot(deltaX, deltaY);
    if (distance > SCROLL_CANCEL_THRESHOLD_PX) {
      clearLongPressTimer(dragState);
      dragState = null;
    }
    return;
  }

  if (!dragState.ghost) return;

  const clampedDx = Math.max(-24, Math.min(24, deltaX * 0.35));
  dragState.ghost.el.style.transform = `translate3d(${clampedDx}px, ${deltaY}px, 0) scale(1.03) rotate(${clampedDx * 0.04}deg)`;

  const ghostRect = dragState.ghost.el.getBoundingClientRect();
  const dragCenterY = ghostRect.top + ghostRect.height / 2;

  const activeIndex = cards.findIndex((c) => c.id === dragState.cardId);
  if (activeIndex === -1) return;

  const newIndex = computeTargetIndex(dragCenterY, activeIndex);
  if (newIndex !== activeIndex) {
    reorderCards(activeIndex, newIndex);
    dragState.currentIndex = newIndex;

    const allCards = Array.from(walletStack.querySelectorAll(".loyalty-card"));
    const placeholderNode = dragState.sourceEl;
    const withoutPlaceholder = allCards.filter((el) => el !== placeholderNode);

    if (newIndex >= withoutPlaceholder.length) {
      walletStack.appendChild(placeholderNode);
    } else {
      walletStack.insertBefore(placeholderNode, withoutPlaceholder[newIndex]);
    }

    syncCardZIndexes();
  }
}

/**
 * Finish or cancel dragging and cleanly settle the ghost card
 */
function handleCardPointerUp(event) {
  if (!dragState || event.pointerId !== dragState.pointerId) return;

  const currentState = dragState;
  clearLongPressTimer(currentState);

  const wasDragging = currentState.isDragging;
  const sourceEl = currentState.sourceEl;
  const ghost = currentState.ghost;

  if (sourceEl.hasPointerCapture(event.pointerId)) {
    try {
      sourceEl.releasePointerCapture(event.pointerId);
    } catch (_) {
      // Ignore if already released
    }
  }

  unlockPageScroll();
  dragState = null;

  if (!wasDragging) {
    sourceEl.classList.remove("drag-placeholder");
    cleanupOrphanGhosts();
    return;
  }

  if (ghost && ghost.el) {
    const targetRect = sourceEl.getBoundingClientRect();
    const landDx = targetRect.left - ghost.baseLeft;
    const landDy = targetRect.top - ghost.baseTop;

    let finished = false;
    const finalizeLanding = () => {
      if (finished) return;
      finished = true;
      destroyGhost(ghost);
      renderWallet();
    };

    ghost.onTransitionEnd = (e) => {
      if (e.target === ghost.el && e.propertyName === "transform") {
        finalizeLanding();
      }
    };

    ghost.el.addEventListener("transitionend", ghost.onTransitionEnd);
    ghost.cleanupTimer = setTimeout(finalizeLanding, 220);

    requestAnimationFrame(() => {
      if (!ghost.el || finished) return;
      ghost.el.classList.add("landing");
      ghost.el.style.transform = `translate3d(${landDx}px, ${landDy}px, 0) scale(1) rotate(0deg)`;
    });
  } else {
    sourceEl.classList.remove("drag-placeholder");
    cleanupOrphanGhosts();
    renderWallet();
  }
}

/**
 * Render all cards in the overlapping wallet stack
 */
function renderWallet() {
  cleanupOrphanGhosts();
  walletStack.innerHTML = "";

  if (cards.length === 0) {
    emptyState.classList.remove("hidden");
    return;
  }

  emptyState.classList.add("hidden");

  cards.forEach((card, index) => {
    const cardEl = document.createElement("div");
    cardEl.className = "loyalty-card";
    cardEl.style.backgroundColor = card.color;
    cardEl.style.zIndex = index + 1;

    cardEl.innerHTML = `
      <div class="card-top-row">
        <span class="card-store-title">${escapeHtml(card.name)}</span>
        <button type="button" class="menu-dots-btn" aria-label="Card options">&#8942;</button>
      </div>
      <div class="card-footer-preview">${escapeHtml(card.code)}</div>
    `;

    cardEl.addEventListener("pointerdown", (event) => handleCardPointerDown(event, cardEl, card.id));
    cardEl.addEventListener("pointermove", handleCardPointerMove);
    cardEl.addEventListener("pointerup", handleCardPointerUp);
    cardEl.addEventListener("pointercancel", handleCardPointerUp);

    cardEl.addEventListener("click", () => {
      if (suppressNextCardClick) {
        suppressNextCardClick = false;
        return;
      }
      openBarcodeViewer(card);
    });

    const dotsBtn = cardEl.querySelector(".menu-dots-btn");
    dotsBtn.addEventListener("pointerdown", (event) => {
      event.stopPropagation();
    });
    dotsBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      openEditModal(card);
    });

    walletStack.appendChild(cardEl);
  });
}

/**
 * Open the full-screen barcode modal for scanning at checkout
 */
function openBarcodeViewer(card) {
  viewerStoreName.textContent = card.name;
  viewerCardHeader.style.backgroundColor = card.color;
  viewerCardCode.textContent = card.code;

  let barcodeFormat = "CODE128";
  if (isValidEan13(card.code)) {
    barcodeFormat = "EAN13";
  } else if (/^\d{8}$/.test(card.code)) {
    barcodeFormat = "EAN8";
  }

  try {
    JsBarcode("#barcodeSvg", card.code, {
      format: barcodeFormat,
      lineColor: "#000000",
      width: 2.2,
      height: 95,
      displayValue: false,
      margin: 10
    });
  } catch (err) {
    JsBarcode("#barcodeSvg", card.code, {
      format: "CODE128",
      lineColor: "#000000",
      width: 2.2,
      height: 95,
      displayValue: false,
      margin: 10
    });
  }

  barcodeModal.classList.remove("hidden");
}

/**
 * Start camera barcode scanner
 */
async function startScanner() {
  scannerContainer.classList.remove("hidden");
  cardForm.classList.add("hidden");

  if (!html5QrScanner) {
    html5QrScanner = new Html5Qrcode("reader");
  }

  try {
    await html5QrScanner.start(
      { facingMode: "environment" },
      {
        fps: 10,
        qrbox: { width: 250, height: 140 }
      },
      (decodedText) => {
        cardCodeInput.value = normalizeScannedCode(decodedText);
        stopScanner();
      },
      () => {}
    );
  } catch (err) {
    console.error("Camera error:", err);
    alert("Could not access camera. Please check browser permissions or HTTPS.");
    stopScanner();
  }
}

/**
 * Stop camera barcode scanner and return to form
 */
async function stopScanner() {
  if (html5QrScanner && html5QrScanner.isScanning) {
    try {
      await html5QrScanner.stop();
    } catch (err) {
      console.error("Error stopping scanner:", err);
    }
  }
  scannerContainer.classList.add("hidden");
  cardForm.classList.remove("hidden");
}

/**
 * Export all saved cards as a downloadable JSON file
 */
function exportCardsToFile() {
  if (cards.length === 0) {
    alert("No cards to export.");
    return;
  }

  const dataStr = JSON.stringify(cards, null, 2);
  const blob = new Blob([dataStr], { type: "application/json" });
  const url = URL.createObjectURL(blob);

  const link = document.createElement("a");
  const dateStamp = new Date().toISOString().slice(0, 10);
  link.href = url;
  link.download = `myCards-backup-${dateStamp}.json`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/**
 * Import cards from a selected JSON backup file
 */
function handleImportFile(event) {
  const file = event.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = (e) => {
    try {
      const imported = JSON.parse(e.target.result);
      if (!Array.isArray(imported)) {
        throw new Error("Invalid backup format.");
      }

      const validCards = imported
        .filter((item) => item && typeof item.name === "string" && typeof item.code === "string")
        .map((item) => ({
          id: item.id || Date.now().toString() + Math.random().toString(36).slice(2, 6),
          name: item.name.trim(),
          code: item.code.trim(),
          color: item.color || "#2563eb"
        }));

      if (validCards.length === 0) {
        alert("No valid cards found in file.");
        return;
      }

      cards = validCards;
      saveCards();
      renderWallet();
      alert(`Successfully imported ${validCards.length} card(s).`);
    } catch (err) {
      console.error("Import error:", err);
      alert("Invalid JSON file. Please select a valid myCards backup.");
    } finally {
      importFileInput.value = "";
    }
  };
  reader.readAsText(file);
}

/**
 * Open the modal to create a new card
 */
function openAddModal() {
  stopScanner();
  formTitle.textContent = "New Card";
  cardIdInput.value = "";
  storeNameInput.value = "";
  cardCodeInput.value = "";
  cardColorInput.value = "#2563eb";
  deleteCardBtn.classList.add("hidden");
  formModal.classList.remove("hidden");
  storeNameInput.focus();
}

/**
 * Open the modal to edit or delete an existing card
 */
function openEditModal(card) {
  stopScanner();
  formTitle.textContent = "Edit Card";
  cardIdInput.value = card.id;
  storeNameInput.value = card.name;
  cardCodeInput.value = card.code;
  cardColorInput.value = card.color;
  deleteCardBtn.classList.remove("hidden");
  formModal.classList.remove("hidden");
}

/**
 * Handle form submission for both creating and updating a card
 */
cardForm.addEventListener("submit", (event) => {
  event.preventDefault();

  const id = cardIdInput.value;
  const name = storeNameInput.value.trim();
  const code = cardCodeInput.value.trim();
  const color = cardColorInput.value;

  if (!name || !code) return;

  if (id) {
    const targetIndex = cards.findIndex((c) => c.id === id);
    if (targetIndex !== -1) {
      cards[targetIndex] = { id, name, code, color };
    }
  } else {
    const newCard = {
      id: Date.now().toString(),
      name,
      code,
      color
    };
    cards.push(newCard);
  }

  saveCards();
  renderWallet();
  formModal.classList.add("hidden");
});

/**
 * Delete currently edited card
 */
deleteCardBtn.addEventListener("click", () => {
  const id = cardIdInput.value;
  if (!id) return;

  cards = cards.filter((c) => c.id !== id);
  saveCards();
  renderWallet();
  formModal.classList.add("hidden");
});

// Event Listeners
scanBtn.addEventListener("click", startScanner);
stopScanBtn.addEventListener("click", stopScanner);
exportBtn.addEventListener("click", exportCardsToFile);
importBtn.addEventListener("click", () => importFileInput.click());
importFileInput.addEventListener("change", handleImportFile);
addCardBtn.addEventListener("click", openAddModal);
infoBtn.addEventListener("click", () => infoModal.classList.remove("hidden"));

document.querySelectorAll(".swatch").forEach((swatch) => {
  swatch.addEventListener("click", () => {
    cardColorInput.value = swatch.dataset.color;
  });
});

document.querySelectorAll("[data-close]").forEach((el) => {
  el.addEventListener("click", () => {
    stopScanner();
    const modalId = el.getAttribute("data-close");
    document.getElementById(modalId).classList.add("hidden");
  });
});

/**
 * Escape HTML characters to prevent XSS
 */
function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

// Initialize application
loadCards();
renderWallet();

// Register Service Worker for offline usage
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch((err) => {
      console.error("Service Worker registration failed:", err);
    });
  });
}