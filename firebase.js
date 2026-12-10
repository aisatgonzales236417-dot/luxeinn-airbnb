// Firebase setup para sa LuxeInn (gamit ang CDN, hindi kailangan ng npm)
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

// Ang web config na ito ay pampubliko ayon sa disenyo ng Firebase.
// Ang proteksyon ay galing sa Authentication settings at security rules sa Firebase Console.
const firebaseConfig = {
  apiKey: "AIzaSyDiJUlWSTsgky2jovHHouZWYUWwweMjVYA",
  authDomain: "luxeinn-staycation.firebaseapp.com",
  projectId: "luxeinn-staycation",
  storageBucket: "luxeinn-staycation.firebasestorage.app",
  messagingSenderId: "200337098234",
  appId: "1:200337098234:web:bcfb36243180fa36769043",
  measurementId: "G-Y66XZT809X"
};

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);
