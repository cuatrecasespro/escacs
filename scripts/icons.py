from pathlib import Path
from PIL import Image, ImageDraw

root = Path(__file__).resolve().parents[1] / 'public'
for size in (192, 512):
    im = Image.new('RGB', (1024, 1024), '#20392f')
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((192,192,832,832), 151, fill='#faf9f5')
    # Broad, high contrast chess-knight silhouette with a cropped mane.
    d.polygon([(318,704),(701,704),(691,655),(653,631),(653,499),(630,421),(578,368),(493,350),(446,297),(437,378),(347,463),(328,530),(365,566),(455,528),(498,510),(478,575),(392,642),(337,650)], fill='#20392f')
    d.ellipse((432,438,460,466), fill='#faf9f5')
    d.rounded_rectangle((587,295,612,355), 12, fill='#a64c38')
    d.rounded_rectangle((638,273,663,340), 12, fill='#a64c38')
    im.resize((size,size),Image.Resampling.LANCZOS).save(root/f'icon-{size}.png')
