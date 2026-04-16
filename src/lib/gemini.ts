import { GoogleGenAI } from "@google/genai";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

export async function blendFaces(
  identity1Images: string[],
  identity2Images: string[],
  options: {
    ratio: number;
    features: Record<string, boolean>;
    resolution: string;
  }
) {
  const model = "gemini-2.5-flash-image";

  const featureInstructions = Object.entries(options.features)
    .filter(([_, enabled]) => enabled)
    .map(([feature]) => feature)
    .join(", ");

  const prompt = `Perform a deep genetic facial synthesis between Person 1 and Person 2.
  References for Person 1: I have provided ${identity1Images.length} images as references for their unique facial structure and markers.
  References for Person 2: I have provided ${identity2Images.length} images as references for their unique facial structure and markers.

  Task:
  1. Analyze the facial structure, bone proportions, and unique identifying traits from all provided reference photos for both individuals.
  2. Synthesize a COMPLETELY NEW, realistic individual who represented a ${options.ratio * 100}% genetic influence from Person 1 and ${(1 - options.ratio) * 100}% from Person 2.
  3. Focus on creating a unified biological offspring appearance, specifically blending traits like: ${featureInstructions}.
  4. CRITICAL: Do NOT overlap, layer, or mask the original images. The output MUST be a single, coherent, fully-rendered new face that looks like a real person.
  5. Avoid any visible seams, ghosting, or transparency effects. This should be a professional forensic-grade facial synthesis.`;

  try {
    const parts: any[] = [];
    
    // Add Person 1 references
    identity1Images.forEach((img, i) => {
      parts.push({ inlineData: { data: img.split(",")[1], mimeType: "image/jpeg" } });
    });

    // Add Person 2 references
    identity2Images.forEach((img, i) => {
      parts.push({ inlineData: { data: img.split(",")[1], mimeType: "image/jpeg" } });
    });

    // Add Prompt
    parts.push({ text: prompt });

    const response = await ai.models.generateContent({
      model,
      contents: { parts },
      config: {
        imageConfig: {
          aspectRatio: "1:1",
        }
      }
    });

    for (const part of response.candidates[0].content.parts) {
      if (part.inlineData) {
        return `data:image/png;base64,${part.inlineData.data}`;
      }
    }
    throw new Error("No image generated");
  } catch (error) {
    console.error("Synthesis error:", error);
    throw error;
  }
}
