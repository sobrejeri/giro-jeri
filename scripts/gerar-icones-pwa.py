"""Gera os ícones nativos dos PWAs com a marca Turiva e pictogramas de função."""
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1] / 'packages' / 'operador'
logo = Image.open(ROOT / 'public/icons/icon-512.png').convert('RGB')
# Marca fiel: mantém o símbolo laranja original e usa distintivo vetorial.
logo = logo.crop((110, 115, 402, 375)).resize((270, 240), Image.Resampling.LANCZOS)
for role, color in [('agencia', '#163F52'), ('vendas', '#086B55'), ('motorista', '#36295A')]:
    im = Image.new('RGB', (512, 512), '#ffffff')
    im.paste(logo, (95, 106))
    draw = ImageDraw.Draw(im)
    # Distintivo dentro da área segura para ícones recortados pelo sistema.
    draw.ellipse((282, 286, 424, 428), fill='white')
    draw.ellipse((290, 294, 416, 420), fill=color)
    if role == 'agencia':
        draw.rounded_rectangle((320, 334, 386, 389), radius=6, outline='white', width=6)
        draw.line((319, 346, 387, 346),fill='white',width=6)
        draw.polygon([(314,334),(326,320),(380,320),(392,334)],fill='white')
        draw.rectangle((345,362,361,389),fill='white')
    elif role == 'vendas':
        draw.polygon([(315,346),(344,317),(385,317),(389,358),(359,387)],fill='white')
        draw.ellipse((365,329,375,339),fill=color)
    else:
        draw.ellipse((315,319,391,395),outline='white',width=8)
        draw.line((320,344,350,357,384,344),fill='white',width=8)
        draw.line((350,357,350,389),fill='white',width=8)
        draw.ellipse((341,348,359,366),fill='white')
    out = ROOT / 'pwa-icons' / role
    out.mkdir(parents=True, exist_ok=True)
    for filename, size in [('icon-512.png',512),('icon-192.png',192),('apple-touch-icon.png',180),('favicon-32.png',32)]:
        im.resize((size,size),Image.Resampling.LANCZOS).save(out/filename,optimize=True)
