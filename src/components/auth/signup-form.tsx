// Importa Firestore y las funciones necesarias
import { doc, setDoc } from 'firebase/firestore';
import { auth, db } from '@/lib/firebase';

// ... dentro de tu handleSubmit, después de crear el usuario:

const userCredential = await createUserWithEmailAndPassword(auth, email, password);
const user = userCredential.user;

// CREAR PERFIL EN FIRESTORE
try {
  await setDoc(doc(db, 'users', user.uid), {
    uid: user.uid,
    name: name,
    email: email,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    role: 'user', // rol por defecto
    status: 'active',
    // Agrega más campos según necesites
  });
  
  console.log('✅ Perfil de usuario creado en Firestore');
} catch (firestoreError) {
  console.error('❌ Error al crear perfil en Firestore:', firestoreError);
  // Puedes decidir si quieres lanzar el error o solo loguearlo
  // Si decides lanzarlo, el usuario sabrá que algo salió mal
  // throw new Error('Error al crear el perfil. Intenta nuevamente.');
}

// Redirigir al dashboard
router.push('/dashboard');
