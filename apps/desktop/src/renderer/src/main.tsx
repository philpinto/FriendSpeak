import React from "react";
import ReactDOM from "react-dom/client";
import "./styles.css";

function App() {
  return (
    <main className="min-h-screen bg-garage-950 text-garage-50">
      <div className="flex min-h-screen items-center justify-center">
        <div className="rounded-lg border border-garage-700 bg-garage-900 p-8 shadow-xl">
          <h1 className="text-3xl font-semibold">GarageNet</h1>
          <p className="mt-3 text-garage-300">Private voice, video, and text chat is bootstrapping.</p>
        </div>
      </div>
    </main>
  );
}

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
