# PriceScout

**AI-Verified Indian Price Comparison in Seconds.**

PriceScout scans major Indian online retailers and uses Google Gemini to filter out accessories, refurbished units, and mismatched listings—showing only exact product matches and real savings.

🔗 **Live Demo:** [price-scout-sigma-indol.vercel.app](https://price-scout-sigma-indol.vercel.app)

---

## 🎥 Demo


https://github.com/user-attachments/assets/42dc857b-80cd-4cac-961e-c70cf52bfa68


<!-- 
  HOW TO ADD YOUR 10-SECOND MP4 VIDEO ON GITHUB:
  1. Open this README.md on GitHub and click the Edit (pencil) icon.
  2. Drag and drop your .mp4 file directly into the editor below this comment.
  3. GitHub will automatically upload it and generate a link that renders as an inline video player.
-->

*(Drag and drop your 10-second `.mp4` demo video here in the GitHub web editor)*

---

## ✨ Key Features

- **Exact-Match AI Filtering:** Uses `gemini-2.5-flash` (with automatic `gemini-2.5-flash-lite` fallback) to verify listings and strip out cases, chargers, refurbished items, and unrelated variants.
- **Multi-Retailer Coverage:** Compares live prices across major Indian stores including Amazon.in, Flipkart, Myntra, Tata CLiQ, Ajio, and specialty retailers.
- **Instant Savings Breakdown:** Automatically highlights the lowest verified price, highest listing, potential savings, and total exact matches found.
- **Flexible Search:** Accepts product names, model codes, or direct store links, plus one-click instant demo queries.
- **Resilient Backend:** Graceful fallback handling ensures results still load even if an upstream AI call is temporarily unavailable.

---

## 🛠️ Tech Stack

| Layer | Technology | Hosting |
| :--- | :--- | :--- |
| **Frontend** | Next.js, React, Tailwind CSS | Vercel |
| **Backend** | Python, FastAPI, Uvicorn | Render |
| **AI & Matching** | Google Gemini API (`gemini-2.5-flash` / `flash-lite`) | Google AI Studio |
| **Product Search** | Web / Shopping Search API | External API |

---

## 🏗️ How It Works

```text
User Query (Product Name / Model Code / URL)
        │
        ▼
Next.js Frontend (Vercel)
        │  POST /api/compare
        ▼
FastAPI Backend (Render)
        ├──► Fetches live Indian store listings
        ├──► Sends candidates to Gemini API for exact-match verification
        └──► Filters accessories/mismatches & calculates savings
        │
        ▼
Verified Price Comparison Cards + Best Deal Highlight
```

---

## 🚀 Local Setup

### 1. Clone the repository
```bash
git clone https://github.com/<your-username>/price-scout.git
cd price-scout
```

### 2. Backend Setup (FastAPI)
```bash
cd backend
python -m venv venv
source venv/bin/activate  # On Windows: venv\Scripts\activate
pip install -r requirements.txt
```

Create a `.env` file in the `backend` directory:
```env
GEMINI_API_KEY=your_gemini_api_key
SERPER_API_KEY=your_serper_api_key
```

Run the backend server:
```bash
uvicorn main:app --reload --port 8000
```

### 3. Frontend Setup (Next.js)
```bash
cd frontend
npm install
```

Create a `.env.local` file in the `frontend` directory:
```env
NEXT_PUBLIC_API_URL=http://localhost:8000
```

Run the development server:
```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

---

## 📡 API Endpoints

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/health` | Health check endpoint (`{"status": "ok"}`) |
| `POST` | `/api/compare` | Accepts a product query and returns AI-verified store listings and savings |

---

## 📝 Note on Cold Starts

The backend is hosted on Render's free tier, which spins down after 15 minutes of inactivity. The first search after an idle period may take ~30–50 seconds while the server wakes up; subsequent searches complete in a few seconds.
