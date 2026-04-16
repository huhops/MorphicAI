/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useCallback } from 'react';
import { useDropzone } from 'react-dropzone';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Camera, 
  Upload, 
  Zap, 
  History, 
  Download, 
  Trash2, 
  ChevronRight, 
  RefreshCw,
  LogOut,
  User,
  Info,
  Layers,
  Sparkles,
  Users,
  Plus,
  X
} from 'lucide-react';
import { GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged, User as FirebaseUser } from 'firebase/auth';
import { collection, addDoc, query, onSnapshot, orderBy, deleteDoc, doc, getDocFromServer } from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Slider } from '@/components/ui/slider';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { toast, Toaster } from 'sonner';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { blendFaces } from './lib/gemini';
import { BLEND_FEATURES, RESOLUTIONS } from './constants';
import { UploadedFace, BlendedResult, BlendFeature, Character, Identity } from './types';
import confetti from 'canvas-confetti';

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// Error Boundary Mock/Component
function ErrorDisplay({ message }: { message: string }) {
  return (
    <div className="p-4 rounded-lg bg-destructive/10 border border-destructive/20 text-destructive text-sm">
      <p className="font-semibold">Something went wrong</p>
      <p className="opacity-80">{message}</p>
    </div>
  );
}

export default function App() {
  const [user, setUser] = useState<FirebaseUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [blending, setBlending] = useState(false);
  const [history, setHistory] = useState<BlendedResult[]>([]);
  const [faceHistory, setFaceHistory] = useState<UploadedFace[]>([]);
  const [characters, setCharacters] = useState<Character[]>([]);
  const [isCreatingCharacter, setIsCreatingCharacter] = useState(false);
  const [newCharName, setNewCharName] = useState("");
  const [newCharImages, setNewCharImages] = useState<string[]>([]);
  
  // Selection state
  const [id1, setId1] = useState<Identity | null>(null);
  const [id2, setId2] = useState<Identity | null>(null);
  const [blendResult, setBlendResult] = useState<string | null>(null);
  const [ratio, setRatio] = useState(0.5);
  const [features, setFeatures] = useState<Record<BlendFeature, boolean>>({
    eyes: true,
    nose: true,
    mouth: true,
    skin: true,
    hair: true,
  });
  const [resolution, setResolution] = useState(RESOLUTIONS[1].value);

  // Auth
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setLoading(false);
      if (u) {
        testConnection();
      }
    });
    return () => unsubscribe();
  }, []);

  const testConnection = async () => {
    try {
      await getDocFromServer(doc(db, 'test', 'connection'));
    } catch (error) {
       // Just catching to log if needed, ignore "not found"
    }
  };

  const login = async () => {
    const provider = new GoogleAuthProvider();
    try {
      await signInWithPopup(auth, provider);
      toast.success("Welcome to AuraBlend AI");
    } catch (e) {
      toast.error("Failed to sign in");
    }
  };

  const logout = () => signOut(auth);

  // Real-time history
  useEffect(() => {
    if (!user) {
      setHistory([]);
      setFaceHistory([]);
      return;
    }

    const bhPath = `users/${user.uid}/blended_history`;
    const qbh = query(collection(db, bhPath), orderBy('timestamp', 'desc'));
    const unsubBH = onSnapshot(qbh, (snapshot) => {
      setHistory(snapshot.docs.map(d => ({ ...d.data(), id: d.id } as BlendedResult)));
    }, (error) => handleFirestoreError(error, OperationType.LIST, bhPath));

    const ufPath = `users/${user.uid}/uploaded_faces`;
    const quf = query(collection(db, ufPath), orderBy('timestamp', 'desc'));
    const unsubUF = onSnapshot(quf, (snapshot) => {
      setFaceHistory(snapshot.docs.map(d => ({ ...d.data(), id: d.id } as UploadedFace)));
    }, (error) => handleFirestoreError(error, OperationType.LIST, ufPath));

    const cPath = `users/${user.uid}/characters`;
    const qc = query(collection(db, cPath), orderBy('timestamp', 'desc'));
    const unsubC = onSnapshot(qc, (snapshot) => {
      setCharacters(snapshot.docs.map(d => ({ ...d.data(), id: d.id } as Character)));
    }, (error) => handleFirestoreError(error, OperationType.LIST, cPath));

    return () => {
      unsubBH();
      unsubUF();
      unsubC();
    };
  }, [user]);

  const onDrop = useCallback(async (acceptedFiles: File[], slot: 1 | 2) => {
    const file = acceptedFiles[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async () => {
      const base64 = reader.result as string;
      const newId: Identity = { type: 'single', id: crypto.randomUUID(), url: base64 };
      if (slot === 1) setId1(newId);
      else setId2(newId);

      if (user) {
        const path = `users/${user.uid}/uploaded_faces`;
        try {
          await addDoc(collection(db, path), {
            url: base64,
            timestamp: Date.now(),
            uid: user.uid,
            id: newId.id,
          });
        } catch (e) {
          handleFirestoreError(e, OperationType.CREATE, path);
        }
      }
    };
    reader.readAsDataURL(file);
  }, [user]);

  const onCharDrop = useCallback(async (acceptedFiles: File[]) => {
    const files = acceptedFiles;
    for (const file of files) {
      const reader = new FileReader();
      reader.onload = () => {
        const base64 = reader.result as string;
        setNewCharImages(prev => [...prev, base64]);
      };
      reader.readAsDataURL(file);
    }
  }, []);

  const saveCharacter = async () => {
    if (!newCharName || newCharImages.length === 0 || !user) {
      toast.error("Character needs a name and at least one image");
      return;
    }

    const path = `users/${user.uid}/characters`;
    try {
      await addDoc(collection(db, path), {
        id: crypto.randomUUID(),
        name: newCharName,
        images: newCharImages,
        timestamp: Date.now(),
        uid: user.uid,
      });
      setNewCharName("");
      setNewCharImages([]);
      setIsCreatingCharacter(false);
      toast.success("Character created!");
    } catch (e) {
      handleFirestoreError(e, OperationType.CREATE, path);
    }
  };

  const { getRootProps: getRoot1, getInputProps: getInput1, isDragActive: active1 } = useDropzone({ 
    onDrop: (f) => onDrop(f, 1),
    multiple: false,
    accept: { 'image/*': [] } 
  } as any);

  const { getRootProps: getRoot2, getInputProps: getInput2, isDragActive: active2 } = useDropzone({ 
    onDrop: (f) => onDrop(f, 2),
    multiple: false,
    accept: { 'image/*': [] }
  } as any);

  const { getRootProps: getRootChar, getInputProps: getInputChar } = useDropzone({ 
    onDrop: onCharDrop,
    multiple: true,
    accept: { 'image/*': [] }
  } as any);

  const handleBlend = async () => {
    if (!id1 || !id2) {
      toast.error("Please provide two identities first");
      return;
    }

    const images1 = id1.type === 'single' ? [id1.url!] : id1.images!;
    const images2 = id2.type === 'single' ? [id2.url!] : id2.images!;

    setBlending(true);
    setBlendResult(null);
    try {
      const result = await blendFaces(images1, images2, { ratio, features, resolution });
      setBlendResult(result);
      confetti({
        particleCount: 150,
        spread: 100,
        origin: { y: 0.6 },
        colors: ['#3E7BFF', '#A349FF', '#FFFFFF']
      });

      if (user) {
        const path = `users/${user.uid}/blended_history`;
        await addDoc(collection(db, path), {
          id: crypto.randomUUID(),
          url: result,
          face1Id: id1.id,
          face2Id: id2.id,
          blendRatio: ratio,
          features: features,
          timestamp: Date.now(),
          uid: user.uid
        });
      }
      toast.success("Genetic synthesis complete!");
    } catch (e) {
      toast.error("Synthesis failed. Try again.");
    } finally {
      setBlending(false);
    }
  };

  const downloadResult = () => {
    if (!blendResult) return;
    const link = document.createElement('a');
    link.href = blendResult;
    link.download = `morphic_synthesis_${Date.now()}.png`;
    link.click();
  };

  const deleteHistoryItem = async (type: 'blend' | 'face' | 'character', id: string) => {
    if (!user) return;
    const collections = {
      blend: 'blended_history',
      face: 'uploaded_faces',
      character: 'characters'
    };
    const path = `users/${user.uid}/${collections[type]}`;
    try {
      await deleteDoc(doc(db, path, id));
      toast.success("Item removed from archive");
    } catch (e) {
      handleFirestoreError(e, OperationType.DELETE, path);
    }
  };

  if (loading) {
    return (
      <div className="h-screen w-full flex items-center justify-center bg-bg text-accent">
        <RefreshCw className="w-8 h-8 animate-spin" />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="h-screen w-full flex flex-col items-center justify-center bg-bg px-4 overflow-hidden relative">
        <div className="absolute inset-0 canvas-gradient opacity-30" />
        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="z-10 text-center space-y-8"
        >
          <div className="space-y-4">
            <h1 className="font-sans text-7xl md:text-9xl font-extrabold tracking-tighter text-white">
              <span className="logo-gradient">MORPHIC</span> AI
            </h1>
            <p className="font-sans text-text-secondary text-lg md:text-xl tracking-[0.3em] uppercase font-bold">
              Face Blending Studio
            </p>
          </div>
          <Button 
            onClick={login}
            className="rounded-lg bg-accent text-white hover:opacity-90 transition-all duration-300 scale-125 px-8 h-12 font-bold"
          >
            Enter the Studio
          </Button>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-bg text-slate-100 font-sans selection:bg-accent/30">
      <Toaster theme="dark" position="top-center" />
      
      {/* Header */}
      <nav className="sticky top-0 z-50 bg-surface border-b border-border px-6 h-16 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="text-xl font-extrabold tracking-tighter"><span className="logo-gradient">MORPHIC</span> AI</div>
        </div>
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2">
            <Badge variant="outline" className="text-[10px] bg-surface-light border-border text-text-secondary">CPU: 12%</Badge>
            <Badge variant="outline" className="text-[10px] bg-surface-light border-border text-text-secondary">VRAM: 4.2GB</Badge>
          </div>
          <Button variant="ghost" size="icon" onClick={logout} className="rounded-lg hover:bg-surface-light">
            <LogOut className="w-4 h-4" />
          </Button>
        </div>
      </nav>

      <main className="max-w-7xl mx-auto p-6 md:p-12 space-y-12">
        <Tabs defaultValue="studio" className="w-full">
          <TabsList className="bg-surface p-1 rounded-lg mb-8 border border-border">
            <TabsTrigger value="studio" className="rounded-md data-[state=active]:bg-accent data-[state=active]:text-white px-8 transition-all duration-300">
              <Zap className="w-3 h-3 mr-2" />
              Studio
            </TabsTrigger>
            <TabsTrigger value="history" className="rounded-md data-[state=active]:bg-accent data-[state=active]:text-white px-8 transition-all duration-300">
              <History className="w-3 h-3 mr-2" />
              Archive
            </TabsTrigger>
            <TabsTrigger value="characters" className="rounded-md data-[state=active]:bg-accent data-[state=active]:text-white px-8 transition-all duration-300">
              <Users className="w-3 h-3 mr-2" />
              Characters
            </TabsTrigger>
          </TabsList>

          <TabsContent value="studio" className="space-y-12 outline-none">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-12">
              {/* Left Side: Uploads & Controls */}
              <div className="lg:col-span-4 space-y-8">
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="text-[12px] uppercase tracking-widest text-text-secondary font-bold">Source Identities</h2>
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <UploadSlot 
                      slot={1} 
                      identity={id1} 
                      active={active1} 
                      getRoot={getRoot1} 
                      getInput={getInput1} 
                    />
                    <UploadSlot 
                      slot={2} 
                      identity={id2} 
                      active={active2} 
                      getRoot={getRoot2} 
                      getInput={getInput2} 
                    />
                  </div>
                </div>

                <div className="space-y-6 bg-surface p-6 rounded-xl border border-border">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <Label className="text-sm font-medium">Genetic Ratio</Label>
                      <span className="text-sm font-mono text-accent">{Math.round(ratio * 100)} / {Math.round((1 - ratio) * 100)}</span>
                    </div>
                    <Slider 
                      value={[ratio]} 
                      onValueChange={(v: number[]) => setRatio(v[0])} 
                      max={1} 
                      step={0.01} 
                      className="py-4"
                    />
                  </div>

                  <Separator className="bg-border" />

                  <div className="space-y-4">
                    <Label className="text-[12px] uppercase tracking-widest text-text-secondary font-bold">Neural Mapping</Label>
                    <div className="space-y-2">
                      {BLEND_FEATURES.map((feat) => (
                        <div key={feat.id} className="flex items-center justify-between p-3 bg-surface-light rounded-lg border border-border group hover:border-accent/40 transition-colors">
                          <label htmlFor={feat.id} className="text-sm font-medium cursor-pointer select-none">
                            {feat.label}
                          </label>
                          <Checkbox 
                            id={feat.id} 
                            checked={features[feat.id as BlendFeature]} 
                            onCheckedChange={(v) => setFeatures(prev => ({ ...prev, [feat.id]: !!v }))}
                            className="border-accent data-[state=checked]:bg-accent data-[state=checked]:text-white"
                          />
                        </div>
                      ))}
                    </div>
                  </div>

                  <Separator className="bg-border" />

                  <div className="space-y-3">
                    <Label className="text-[12px] uppercase tracking-widest text-text-secondary font-bold">Synthesis Resolution</Label>
                    <div className="grid grid-cols-2 gap-2">
                      {RESOLUTIONS.map((res) => (
                        <Button
                          key={res.value}
                          variant={resolution === res.value ? 'default' : 'ghost'}
                          size="sm"
                          onClick={() => setResolution(res.value)}
                          className={cn(
                            "text-[11px] h-9 rounded-lg border border-border transition-all duration-300",
                            resolution === res.value 
                              ? "bg-accent text-white" 
                              : "bg-surface-light hover:bg-surface-light text-slate-400"
                          )}
                        >
                          {res.label}
                        </Button>
                      ))}
                    </div>
                  </div>
                </div>

                <Button 
                  onClick={handleBlend} 
                  disabled={blending || !id1 || !id2}
                  className="w-full rounded-xl h-14 bg-accent text-white hover:opacity-90 transition-all duration-300 font-bold tracking-widest uppercase text-sm group overflow-hidden relative shadow-2xl shadow-accent/20"
                >
                  {blending ? (
                    <span className="flex items-center gap-2">
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      Synthesizing...
                    </span>
                  ) : (
                    <span className="flex items-center gap-2 relative z-10">
                      Initiate Fusion
                      <ChevronRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
                    </span>
                  )}
                  <motion.div 
                    initial={{ left: '-100%' }}
                    animate={blending ? { left: '100%' } : { left: '-100%' }}
                    transition={{ duration: 1.5, repeat: Infinity, ease: 'linear' }}
                    className="absolute inset-0 bg-gradient-to-r from-transparent via-accent/20 to-transparent w-full skew-x-12"
                  />
                </Button>
              </div>

              {/* Right Side: Result Stage */}
              <div className="lg:col-span-8 flex flex-col gap-6">
                <div className="flex items-center justify-between">
                  <h2 className="text-[12px] uppercase tracking-widest text-text-secondary font-bold">Result Canvas</h2>
                  <div className="flex items-center gap-4">
                    {blendResult && (
                      <Button variant="ghost" size="sm" onClick={downloadResult} className="text-xs bg-surface-light h-8 rounded-lg border border-border text-accent hover:text-accent">
                        <Download className="w-3 h-3 mr-2" />
                        Download High-Res
                      </Button>
                    )}
                  </div>
                </div>

                <div className="relative aspect-square lg:aspect-video rounded-3xl overflow-hidden canvas-gradient border border-border flex items-center justify-center p-8 group shadow-2xl">
                  <AnimatePresence mode="wait">
                    {blendResult ? (
                      <motion.div 
                        key={blendResult}
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        className="relative w-full h-full flex items-center justify-center"
                      >
                        <img 
                          src={blendResult} 
                          className="max-h-full max-w-full object-contain rounded-full border-2 border-accent shadow-[0_0_40px_rgba(62,123,255,0.3)] relative z-10"
                          referrerPolicy="no-referrer"
                        />
                      </motion.div>
                    ) : (
                      <motion.div 
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        className="flex flex-col items-center gap-4 text-text-secondary"
                      >
                        {blending ? (
                          <div className="space-y-6 text-center">
                            <div className="relative w-24 h-24 mx-auto">
                              <div className="absolute inset-0 border-2 border-accent/20 rounded-full" />
                              <motion.div 
                                animate={{ rotate: 360 }}
                                transition={{ duration: 2, repeat: Infinity, ease: 'linear' }}
                                className="absolute inset-0 border-t-2 border-accent rounded-full"
                              />
                            </div>
                            <div className="space-y-1">
                              <p className="text-accent font-bold text-sm tracking-widest animate-pulse uppercase">Studio Rendering Pipeline Active</p>
                              <p className="text-[10px] opacity-60 uppercase tracking-widest font-bold">Latency: 45ms • Neural Mapping</p>
                            </div>
                          </div>
                        ) : (
                          <>
                            <div className="w-20 h-20 rounded-full bg-surface-light border border-border flex items-center justify-center mb-2 shadow-inner">
                              <Sparkles className="w-8 h-8 opacity-20" />
                            </div>
                            <p className="italic text-2xl text-slate-500">Morphic Synthesis Stage</p>
                            <p className="text-[10px] uppercase tracking-[0.2em] opacity-40 max-w-[240px] text-center font-bold">Awaiting source identities for morphic transformation</p>
                          </>
                        )}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </div>
            </div>
          </TabsContent>

          <TabsContent value="history" className="space-y-12 outline-none">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-12">
              <section className="space-y-6">
                <div className="flex items-center justify-between">
                  <h3 className="text-[12px] uppercase tracking-widest text-text-secondary font-bold">Recent Blends</h3>
                  <Badge className="text-[10px] bg-surface-light border border-border text-text-secondary rounded-sm">{history.length} ARCHIVED</Badge>
                </div>
                <ScrollArea className="h-[600px] pr-4">
                  <div className="grid grid-cols-2 gap-4">
                    {history.map((item) => {
                      const Comp = HistoryItem as any;
                      return (
                        <Comp 
                          key={item.id} 
                          item={item} 
                          onDelete={() => deleteHistoryItem('blend', item.id)} 
                          onSelect={() => setBlendResult(item.url)}
                        />
                      );
                    })}
                    {history.length === 0 && (
                      <div className="col-span-2 py-20 text-center bg-surface rounded-xl border border-dashed border-border opacity-50 italic">
                        No previous blends found.
                      </div>
                    )}
                  </div>
                </ScrollArea>
              </section>

              <section className="space-y-6">
                <div className="flex items-center justify-between">
                  <h3 className="text-[12px] uppercase tracking-widest text-text-secondary font-bold">Source Faces</h3>
                  <Badge className="text-[10px] bg-surface-light border border-border text-text-secondary rounded-sm">{faceHistory.length} ARCHIVED</Badge>
                </div>
                <ScrollArea className="h-[600px] pr-4">
                  <div className="grid grid-cols-3 gap-4">
                    {faceHistory.map((item) => (
                      <FaceHistoryItem 
                        key={item.id} 
                        item={item} 
                        onDelete={() => deleteHistoryItem('face', item.id)} 
                        onSelect={(face) => {
                          const newId: Identity = { type: 'single', id: face.id, url: face.url };
                          if (!id1) setId1(newId);
                          else setId2(newId);
                          toast.info("Identity moved to studio");
                        }}
                      />
                    ))}
                    {faceHistory.length === 0 && (
                      <div className="col-span-3 py-20 text-center bg-surface rounded-xl border border-dashed border-border opacity-50 italic">
                        No previous uploads found.
                      </div>
                    )}
                  </div>
                </ScrollArea>
              </section>
            </div>
          </TabsContent>

          <TabsContent value="characters" className="space-y-8 outline-none">
            <div className="flex items-center justify-between">
              <div className="space-y-1">
                <h2 className="text-2xl font-bold logo-gradient">Identity Matrix</h2>
                <p className="text-sm text-text-secondary uppercase tracking-widest font-bold text-[10px]">Create multi-reference character profiles</p>
              </div>
              <Button 
                onClick={() => setIsCreatingCharacter(true)}
                className="bg-accent text-white hover:opacity-90 rounded-lg px-6"
              >
                <Plus className="w-4 h-4 mr-2" />
                Initialize Character
              </Button>
            </div>

            {isCreatingCharacter && (
              <Card className="bg-surface border-accent/30 shadow-2xl shadow-accent/5 ring-1 ring-accent/20">
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <div>
                      <CardTitle className="text-white">Neural Character Profiling</CardTitle>
                      <CardDescription className="text-text-secondary">Provide profile name and multiple reference angles</CardDescription>
                    </div>
                    <Button variant="ghost" size="icon" onClick={() => setIsCreatingCharacter(false)} className="text-text-secondary hover:text-white">
                      <X className="w-4 h-4" />
                    </Button>
                  </div>
                </CardHeader>
                <CardContent className="space-y-6">
                  <div className="space-y-2">
                    <Label className="uppercase tracking-widest text-[10px] font-bold text-text-secondary">Profile Name</Label>
                    <input 
                      type="text" 
                      placeholder="e.g. Archetype Zero"
                      value={newCharName}
                      onChange={(e) => setNewCharName(e.target.value)}
                      className="w-full bg-surface-light border border-border rounded-lg h-12 px-4 focus:border-accent focus:ring-1 focus:ring-accent outline-none text-white transition-all"
                    />
                  </div>

                  <div className="space-y-4">
                    <Label className="uppercase tracking-widest text-[10px] font-bold text-text-secondary">Reference Data ({newCharImages.length} frames)</Label>
                    <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-4">
                      <div 
                        {...getRootChar()} 
                        className="aspect-square rounded-xl border border-dashed border-border hover:border-accent hover:bg-accent/5 flex items-center justify-center cursor-pointer transition-all"
                      >
                        <input {...getInputChar()} />
                        <Plus className="w-6 h-6 text-text-secondary" />
                      </div>
                      {newCharImages.map((img, idx) => (
                        <div key={idx} className="relative aspect-square group">
                          <img src={img} className="w-full h-full object-cover rounded-xl border border-border" referrerPolicy="no-referrer" />
                          <button 
                            onClick={() => setNewCharImages(prev => prev.filter((_, i) => i !== idx))}
                            className="absolute -top-2 -right-2 bg-destructive text-white rounded-full p-1 opacity-0 group-hover:opacity-100 transition-opacity"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                    <p className="text-[10px] text-text-secondary italic uppercase tracking-widest opacity-60">Upload multiple angles for higher synthesis accuracy</p>
                  </div>

                  <Button onClick={saveCharacter} className="w-full h-12 bg-accent text-white font-bold uppercase tracking-widest rounded-lg">
                    Finalize Identity Profile
                  </Button>
                </CardContent>
              </Card>
            )}

            <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-4 gap-6">
              {characters.map(char => (
                <CharacterCard 
                  key={char.id} 
                  char={char} 
                  onDelete={() => deleteHistoryItem('character', char.id)}
                  onSelect={() => {
                    const newId: Identity = { 
                      type: 'character', 
                      id: char.id, 
                      name: char.name, 
                      images: char.images 
                    };
                    if (!id1) setId1(newId);
                    else setId2(newId);
                    toast.info(`${char.name} moved to studio`);
                  }}
                />
              ))}
              {characters.length === 0 && !isCreatingCharacter && (
                <div className="col-span-full py-32 text-center bg-surface/50 rounded-2xl border border-dashed border-border opacity-40">
                  <Users className="w-12 h-12 mx-auto mb-4 opacity-20" />
                  <p className="italic text-lg">No identities synthesized yet.</p>
                  <p className="text-xs uppercase tracking-widest mt-2">Initialize a character profile to begin</p>
                </div>
              )}
            </div>
          </TabsContent>
        </Tabs>
      </main>

      <footer className="p-8 border-t border-border flex flex-col md:flex-row items-center justify-between gap-6 opacity-40 text-[10px] uppercase tracking-[0.2em] font-bold">
        <span>MORPHIC AI Studio • v4.2.0 • Pro Edition</span>
        <div className="flex items-center gap-8">
          <span>Status: Rendering Optimized</span>
          <span>Latency: 45ms</span>
          <span>Security: Verified</span>
        </div>
      </footer>
    </div>
  );
}

function UploadSlot({ slot, identity, active, getRoot, getInput }: any) {
  const image = identity?.type === 'single' ? identity.url : identity?.images?.[0];
  const isChar = identity?.type === 'character';

  return (
    <div 
      {...getRoot()} 
      className={cn(
        "relative aspect-square rounded-xl border border-dashed transition-all duration-500 flex flex-col items-center justify-center gap-2 cursor-pointer group overflow-hidden",
        identity ? "border-border" : "border-border hover:border-accent hover:bg-accent/5",
        active && "border-accent bg-accent/10 scale-[0.98]"
      )}
    >
      <input {...getInput()} />
      {identity ? (
        <>
          <img src={image} className="w-full h-full object-cover rounded-lg" referrerPolicy="no-referrer" />
          <div className="absolute inset-0 bg-black/70 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center p-4">
            {isChar && <Badge className="absolute top-2 right-2 bg-accent text-[8px]">{identity.images?.length} FRAMES</Badge>}
            <RefreshCw className="w-5 h-5 text-white mb-2" />
            <p className="text-[8px] uppercase tracking-widest text-center text-white font-bold">
              {isChar ? `Character: ${identity.name}` : `Identity ${slot}`}
            </p>
          </div>
        </>
      ) : (
        <>
          <div className="w-10 h-10 rounded-full bg-surface-light flex items-center justify-center group-hover:scale-110 transition-transform">
            <Camera className="w-4 h-4 text-text-secondary group-hover:text-accent transition-colors" />
          </div>
          <p className="text-[10px] uppercase tracking-widest text-text-secondary font-bold">Slot {slot}</p>
        </>
      )}
    </div>
  );
}

interface HistoryItemProps {
  item: BlendedResult;
  onDelete: () => Promise<void> | void;
  onSelect: () => void;
}

function HistoryItem({ item, onDelete, onSelect }: HistoryItemProps) {
  return (
    <motion.div 
      initial={{ opacity: 0, scale: 0.9 }}
      animate={{ opacity: 1, scale: 1 }}
      className="group relative aspect-square rounded-xl overflow-hidden bg-surface-light border border-border cursor-pointer"
      onClick={onSelect}
    >
      <img src={item.url} className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-110 opacity-80 group-hover:opacity-100" referrerPolicy="no-referrer" />
      <div className="absolute inset-0 bg-gradient-to-t from-bg via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity p-3 flex flex-col justify-end">
        <div className="flex items-center justify-between mb-2">
          <p className="text-[9px] font-mono text-accent uppercase tracking-tighter">
            {new Date(item.timestamp).toLocaleDateString()}
          </p>
          <Button 
            variant="ghost" 
            size="icon" 
            onClick={(e) => { e.stopPropagation(); onDelete(); }} 
            className="w-6 h-6 rounded-md bg-destructive/10 text-destructive hover:bg-destructive hover:text-white transition-all"
          >
            <Trash2 className="w-3 h-3" />
          </Button>
        </div>
      </div>
    </motion.div>
  );
}

function CharacterCard({ char, onDelete, onSelect }: any) {
  return (
    <Card className="bg-surface border-border overflow-hidden hover:border-accent/40 shadow-xl transition-all duration-300 group">
      <div className="relative aspect-square">
        <img src={char.images[0]} className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-110" referrerPolicy="no-referrer" />
        <div className="absolute inset-0 bg-gradient-to-t from-bg via-transparent to-transparent opacity-80" />
        <div className="absolute bottom-4 left-4 right-4">
          <p className="text-white font-bold text-sm tracking-tight truncate">{char.name}</p>
          <div className="flex items-center gap-2 mt-1">
             <Badge className="text-[8px] bg-accent/20 text-accent border-none">{char.images.length} REFERENCES</Badge>
          </div>
        </div>
        <div className="absolute top-2 right-2 flex gap-2 opacity-0 group-hover:opacity-100 transition-opacity">
          <Button size="icon" variant="destructive" className="h-7 w-7 rounded-sm" onClick={(e) => { e.stopPropagation(); onDelete(); }}>
            <Trash2 className="w-3 h-3" />
          </Button>
        </div>
      </div>
      <CardContent className="p-3">
        <Button 
          onClick={onSelect}
          className="w-full h-8 text-[10px] uppercase tracking-widest font-bold bg-surface-light border border-border hover:bg-accent hover:text-white hover:border-accent transition-all duration-300"
        >
          Select ID
        </Button>
      </CardContent>
    </Card>
  );
}

interface FaceHistoryItemProps {
  item: UploadedFace;
  onDelete: () => Promise<void> | void;
  onSelect: (face: UploadedFace) => void;
}

function FaceHistoryItem({ item, onDelete, onSelect }: any) {
  return (
    <motion.div 
      initial={{ opacity: 0, scale: 0.9 }}
      animate={{ opacity: 1, scale: 1 }}
      className="group relative aspect-square rounded-full overflow-hidden bg-surface-light border border-border cursor-pointer shadow-lg"
      onClick={() => onSelect(item)}
    >
      <img src={item.url} className="w-full h-full object-cover opacity-80 group-hover:opacity-100 transition-opacity" referrerPolicy="no-referrer" />
      <div className="absolute inset-0 bg-accent/20 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col items-center justify-center p-3">
        <Button 
          variant="ghost" 
          size="icon" 
          onClick={(e) => { e.stopPropagation(); onDelete(); }} 
          className="absolute top-1 right-1 w-6 h-6 rounded-full bg-destructive/20 text-destructive hover:bg-destructive hover:text-white transition-all"
        >
          <Trash2 className="w-3 h-3" />
        </Button>
      </div>
    </motion.div>
  );
}
