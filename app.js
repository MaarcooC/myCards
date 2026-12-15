// Storage key used in browser localStorage
const STORAGE_KEY = "myCards_data_v1";

// Application state
let cards = [];
let html5QrScanner = null;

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
 * Render all cards in the overlapping wallet stack
 */
// Stato del drag-and-drop
let dragState = null;
let suppressNextCardClick = false;

/**
 * Riordina l'array cards spostando l'elemento da fromIndex a toIndex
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
 * Aggiorna gli z-index in base all'ordine attuale dell'array cards
 */
function syncCardZIndexes() {
  const cardEls = walletStack.querySelectorAll(".loyalty-card");
  cardEls.forEach((el, idx) => {
    if (!el.classList.contains("dragging")) {
      el.style.zIndex = idx + 1;
    }
  });
}

/**
 * Calcola l'indice di destinazione in base alla posizione verticale del puntatore
 */
function getTargetIndexFromPointerY(pointerY, draggedIndex) {
  const cardEls = Array.from(walletStack.querySelectorAll(".loyalty-card"));
  let targetIndex = cardEls.length - 1;

  for (let i = 0; i < cardEls.length; i++) {
    const rect = cardEls[i].getBoundingClientRect();
    const midpointY = rect.top + rect.height / 2;
    if (pointerY < midpointY) {
      targetIndex = i;
      break;
    }
  }

  return Math.max(0, Math.min(draggedIndex < targetIndex ? targetIndex : targetIndex, cards.length - 1));
}

/**
 * Avvia il trascinamento di una carta
 */
function handleCardPointerDown(event, cardEl, cardId) {
  // Ignora click/tap sul tasto opzioni o pulsanti interni
  if (event.target.closest(".menu-dots-btn")) return;
  // Ignora tasto destro del mouse
  if (event.pointerType === "mouse" && event.button !== 0) return;

  const startIndex = cards.findIndex((c) => c.id === cardId);
  if (startIndex === -1) return;

  cardEl.setPointerCapture(event.pointerId);

  dragState = {
    pointerId: event.pointerId,
    cardId,
    cardEl,
    startX: event.clientX,
    startY: event.clientY,
    currentIndex: startIndex,
    isDragging: false
  };
}

/**
 * Aggiorna posizione visiva e ordine durante il trascinamento
 */
function handleCardPointerMove(event) {
  if (!dragState || event.pointerId !== dragState.pointerId) return;

  const deltaX = event.clientX - dragState.startX;
  const deltaY = event.clientY - dragState.startY;
  const distance = Math.hypot(deltaX, deltaY);

  // Soglia di 8px per distinguere il drag da un semplice tap
  if (!dragState.isDragging && distance > 8) {
    dragState.isDragging = true;
    suppressNextCardClick = true;
    dragState.cardEl.classList.add("dragging");
    dragState.cardEl.style.zIndex = cards.length + 10;
  }

  if (!dragState.isDragging) return;

  // Muove la carta seguendo il dito/cursore
  dragState.cardEl.style.transform = `translate3d(${deltaX * 0.25}px, ${deltaY}px, 0) scale(1.03)`;

  const activeIndex = cards.findIndex((c) => c.id === dragState.cardId);
  if (activeIndex === -1) return;

  const newIndex = getTargetIndexFromPointerY(event.clientY, activeIndex);
  if (newIndex !== activeIndex) {
    reorderCards(activeIndex, newIndex);
    dragState.currentIndex = newIndex;

    // Riordina i nodi nel DOM mantenendo la carta trascinata al suo posto
    const allCards = Array.from(walletStack.querySelectorAll(".loyalty-card"));
    const draggedNode = dragState.cardEl;
    const withoutDragged = allCards.filter((el) => el !== draggedNode);

    if (newIndex >= withoutDragged.length) {
      walletStack.appendChild(draggedNode);
    } else {
      walletStack.insertBefore(draggedNode, withoutDragged[newIndex]);
    }

    syncCardZIndexes();
    dragState.cardEl.style.zIndex = cards.length + 10;
  }
}

/**
 * Conclude o annulla il trascinamento
 */
function handleCardPointerUp(event) {
  if (!dragState || event.pointerId !== dragState.pointerId) return;

  const wasDragging = dragState.isDragging;
  const cardEl = dragState.cardEl;

  if (cardEl.hasPointerCapture(event.pointerId)) {
    cardEl.releasePointerCapture(event.pointerId);
  }

  cardEl.classList.remove("dragging");
  cardEl.style.transform = "";
  dragState = null;

  if (wasDragging) {
    renderWallet();
    setTimeout(() => {
      suppressNextCardClick = false;
    }, 0);
  }
}

/**
 * Render all cards in the overlapping wallet stack
 */
function renderWallet() {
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
      if (suppressNextCardClick) return;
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