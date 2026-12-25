import { useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { api } from '../lib/api'

const SEGUNDOS = 3

/**
 * Conta uma visualização a cada vez que o vídeo toca por 3 segundos. Sair do
 * vídeo e assistir de novo conta mais uma; ficar nele repetindo, não.
 * `comControles`: a pausa é a pessoa parando para olhar, não saindo do vídeo.
 */
export function useVisualizacao(ref, postId, { comControles = false } = {}) {
  const qc = useQueryClient()
  useEffect(() => {
    const el = ref.current
    if (!el || !postId) return
    let desde = 0, tocado = 0, contou = false, timer
    const contar = () => {
      contou = true
      api.registrarVisualizacao(postId).then((r) => {
        if (Number.isFinite(r?.total)) qc.setQueryData(['feed'], (f) => (Array.isArray(f) ? f.map((p) => (p.id === postId ? { ...p, view_count: r.total } : p)) : f))
      }).catch(() => {})
    }
    const tocar = () => {
      if (desde || contou) return
      desde = Date.now()
      timer = setTimeout(contar, Math.max(0, SEGUNDOS * 1000 - tocado))
    }
    const parar = () => { if (desde) tocado += Date.now() - desde; desde = 0; clearTimeout(timer) }
    // Pausado só porque a tela cheia abriu por cima: ainda é a mesma vez.
    const sair = () => { parar(); if (!comControles && !el.dataset.atras) { tocado = 0; contou = false } }
    if (!el.paused && el.readyState > 2) tocar()
    el.addEventListener('playing', tocar)
    el.addEventListener('waiting', parar)
    el.addEventListener('pause', sair)
    return () => { parar(); el.removeEventListener('playing', tocar); el.removeEventListener('waiting', parar); el.removeEventListener('pause', sair) }
  }, [postId]) // eslint-disable-line react-hooks/exhaustive-deps
}
