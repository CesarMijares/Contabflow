// env.d.ts
declare namespace NodeJS {
  interface ProcessEnv {
    // Firebase
    NEXT_PUBLIC_FIREBASE_API_KEY: string;
    NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: string;
    NEXT_PUBLIC_FIREBASE_PROJECT_ID: string;
    NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET: string;
    NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID: string;
    NEXT_PUBLIC_FIREBASE_APP_ID: string;
    NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID: string;
    
    // Gemini
    GOOGLE_AI_API_KEY: string;
    NEXT_PUBLIC_GEMINI_API_KEY: string;
    
    // App
    NEXT_PUBLIC_APP_URL: string;
    NODE_ENV: 'development' | 'production';
    NEXTAUTH_SECRET: string;
  }
}