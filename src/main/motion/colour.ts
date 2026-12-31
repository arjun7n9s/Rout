// Colours on their way between pictures and video. A JPEG has other numbers for them than HD video, and FFmpeg in a hurry
// rounds them all down: a grey comes out four levels colder. With these flags it doesn't.
const EXACT = 'flags=accurate_rnd+full_chroma_int+full_chroma_inp';

export const FROM_JPEG = `scale=in_range=pc:in_color_matrix=bt601:out_range=tv:out_color_matrix=bt709:${EXACT}`;
export const toJpeg = (matrix: string): string => `scale=in_color_matrix=${matrix}:out_color_matrix=bt601:out_range=pc:${EXACT}`;
