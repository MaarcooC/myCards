# myCards

**myCards** is a minimalist, ad-free Progressive Web App (PWA) designed to store and display your supermarket and retail loyalty cards in a clean, wallet-style interface. 

Built with a permanent dark theme and zero tracking, it works completely offline and runs smoothly on both iOS and Android without requiring an app store installation.

Try it here [myCards](https://maarcooc.github.io/myCards)

<p align="center">
  <img src="images/preview1.PNG" width="45%" alt="Preview 1" />
  &nbsp;&nbsp;
  <img src="images/preview2.PNG" width="45%" alt="Preview 2" />
</p>

---

## Features

- **Wallet-Style Stack:** Cards are displayed in an overlapping vertical stack showing the store name at the top for quick scrolling and one-tap access.
- **Checkout-Ready Barcode Viewer:** Tapping a card opens a high-contrast, bright white barcode modal optimized for supermarket optical scanners (automatically supporting EAN-13, EAN-8, and CODE128 formats).
- **Camera Barcode Scanner:** Scan physical loyalty cards directly using your phone's rear camera, with automatic leading-zero restoration for EAN-13 codes.
- **Full Customization:** Tap the three-dots menu (`⋮`) on any card to edit the store name, change the card color, or delete it.
- **100% Offline Support:** Powered by a Service Worker (`sw.js`) and `localStorage`, your cards load instantly even inside stores with no mobile reception.
- **Local Backup (Export / Import):** Export your cards to a portable `.json` file or restore them anytime across devices.

---

## How It Works

1. **Data Storage:** All card details (store name, barcode number, and color) are saved locally in your browser's `localStorage`. No external servers or accounts are involved.
2. **Custom Card Order:** Long-press and drag cards up or down to organize your wallet stack, with your preferred order saved automatically.
3. **Barcode Generation:** Uses [JsBarcode](https://github.com/lindell/JsBarcode) to dynamically render crisp SVG barcodes from your saved numbers.
4. **Camera Scanning:** Uses [html5-qrcode](https://github.com/mebjas/html5-qrcode) to decode barcodes via the browser's camera API.
5. **Offline Caching:** On first visit, `sw.js` caches the HTML, CSS, JavaScript, and external barcode libraries so the app can launch in airplane mode.

> **Important Note for Safari Users:** Safari automatically clears `localStorage` and offline caches if the web app is not opened for **7 consecutive days**. To avoid this, simply use **Google Chrome** instead of Safari, and keep a backup `.json` file using the **Export** button just in case.

---

## How to Use

### 1. Hosting / Deployment
Because browser camera access requires a secure context (**HTTPS**), host the project files on any static hosting provider:
- **GitHub Pages:** Push the repository to GitHub and enable GitHub Pages in the repository settings.
- **Netlify / Vercel:** Drag and drop the project folder onto Netlify Drop or deploy via Vercel.

### 2. Installing on Your Phone
- **Chrome (Android & iOS):** Open the hosted URL in Chrome, tap the **Share** or **three-dots menu** icon, and select **Add to Home Screen** or **Install app**.
- **Safari (iOS):** Open the hosted URL, tap the **Share** button, and select **Add to Home Screen**.

### 3. Managing Cards
- **Add a Card:** Tap **+ Add**, enter the store name, type the barcode number or tap **Scan** to use your camera, pick a color, and tap **Save Card**.
- **Use at Checkout:** Tap any card in your stack to bring up the full-screen barcode.
- **Edit or Delete:** Tap the **`⋮`** icon on the top-right corner of a card.
- **Backup & Restore:** Use **Export** in the top header to download a `myCards-backup-YYYY-MM-DD.json` file, and **Import** to load it back.

---

*Note: This app was created with AI.*
