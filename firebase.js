// Firebase setup para sa LuxeInn (gamit ang CDN, hindi kailangan ng npm)
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

// Ang web config na ito ay pampubliko ayon sa disenyo ng Firebase.
// Ang proteksyon ay galing sa Authentication settings at security rules sa Firebase Console.
const firebaseConfig = {
  apiKey: "AIzaSyDzDrUqORd8t_xQWPJ2KiX9lNc3TdTXZ1k",
  authDomain: "hotel-7a017.firebaseapp.com",
  projectId: "hotel-7a017",
  storageBucket: "hotel-7a017.firebasestorage.app",
  messagingSenderId: "185057451583",
  appId: "1:185057451583:web:f69d8d9b38bf058c2b228a",
  measurementId: "G-XWWBDEN6W3"
};

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);
