export interface BareParagraphHit { file: string; line: number; fingerprint: string }
export interface BareParagraphException { file: string; fingerprint: string; count: number; reason: string }
export function findBareParagraphsInSource(source: string, file?: string): BareParagraphHit[]
export function findBareParagraphs(): BareParagraphHit[]
export function unexpectedParagraphs(found: BareParagraphHit[], baseline: BareParagraphException[]): BareParagraphHit[]
