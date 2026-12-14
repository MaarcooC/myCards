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
  // If 12 digits, check if prepending '0' produces a valid EAN-13 barcode
  if (/^\d{12}$/.test(cleaned) && isValidEan13("0" + cleaned)) {
    return "0" + cleaned;
  }
  return cleaned;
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

    // Open barcode viewer when tapping the card body
    cardEl.addEventListener("click", () => openBarcodeViewer(card));

    // Open edit modal when tapping the three dots icon
    const dotsBtn = cardEl.querySelector(".menu-dots-btn");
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

  // Choose optimal barcode symbology based on code structure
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
    // Fallback to CODE128 if specific format fails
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
        // Restore leading zero if needed, then stop camera
        cardCodeInput.value = normalizeScannedCode(decodedText);
        stopScanner();
      },
      () => {
        // Ignore frame-by-frame scan misses
      }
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

      // Validate items structure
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
      // Reset input so the same file can be selected again if needed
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