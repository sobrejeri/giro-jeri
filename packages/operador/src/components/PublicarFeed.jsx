import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { ImagePlus, Loader2, Trash2, Film } from 'lucide-react'
import { api } from '../lib/api'
import Card, { CardHeader, CardBody } from './ui/Card'
import Button from './ui/Button'
import Input from './ui/Input'
import MarcasDaGrade from '../../../shared/MarcasDaGrade.jsx'
import EditorMidias, { useMidias } from '../../../shared/EditorMidias.jsx'

// Publicação do operador na Descubra — fotos/vídeos dos serviços prestados.
// Aparece no feed e no perfil público do operador, atribuída a ele.
// `soFormulario`: só o formulário (a grade fica na tela de Publicações, como no Instagram).
export default function PublicarFeed({ meId, soFormulario = false, onPublicado }) {
  const qc = useQueryClient()
  const midias = useMidias(api)
  const [title, setTitle]       = useState('')
  const [caption, setCaption]   = useState('')
  const [error, setError]       = useState('')

  const { data: feed } = useQuery({ queryKey: ['feed'], queryFn: () => api.getFeed(), staleTime: 30_000 })
  const meusPosts = (Array.isArray(feed) ? feed : (feed?.data || [])).filter((p) => p.created_by_user_id === meId)

  const publish = useMutation({
    mutationFn: () => api.createPost({
      title: title.trim() || 'Serviço',
      body: caption.trim() || null,
      ...midias.campos(),
      kind: 'event',
    }),
    onSuccess: () => {
      midias.definir([]); setTitle(''); setCaption('')
      qc.invalidateQueries({ queryKey: ['feed'] })
      onPublicado?.()
    },
    onError: (err) => setError(err?.message || 'Erro ao publicar.'),
  })

  const del = useMutation({
    mutationFn: (id) => api.deletePost(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['feed'] }),
  })

  const temMidia = midias.itens.length > 0
  const canPublish = temMidia && !midias.ocupado && !publish.isPending

  return (
    <Card>
      {!soFormulario && <CardHeader>
        <div className="flex items-center gap-2">
          <ImagePlus size={16} className="text-gray-400" />
          <h2 className="text-sm font-semibold text-gray-700">Publicar na Descubra</h2>
        </div>
      </CardHeader>}
      <CardBody>
        <p className="text-xs text-gray-500 mb-3">
          Aparece na Descubra e no seu perfil público, com o seu nome.
        </p>

        <EditorMidias m={midias} className="mb-3" />

        {temMidia && (
          <div className="space-y-2 mb-3">
            <Input label="Título" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ex.: Passeio de buggy" maxLength={200} />
            <Input label="Legenda (opcional)" value={caption} onChange={(e) => setCaption(e.target.value)} placeholder="Conte sobre o serviço" maxLength={500} />
          </div>
        )}

        {error && <p role="alert" className="text-xs text-red-500 mb-2">{error}</p>}

        <Button onClick={() => { setError(''); publish.mutate() }} disabled={!canPublish} className="w-full">
          {publish.isPending ? <><Loader2 size={16} className="animate-spin" /> Publicando…</> : <><Film size={16} /> Publicar</>}
        </Button>

        {/* Minhas publicações */}
        {!soFormulario && meusPosts.length > 0 && (
          <div className="mt-5">
            <p className="text-xs font-semibold text-gray-500 mb-2">Minhas publicações ({meusPosts.length})</p>
            <div className="grid grid-cols-3 gap-1">
              {meusPosts.map((p) => (
                <div key={p.id} className="relative aspect-square rounded-lg overflow-hidden bg-gray-100 group">
                  {p.image_url ? (
                    <img src={p.image_url} alt="" className="w-full h-full object-cover" />
                  ) : (
                    <video src={`${p.video_url}#t=0.1`} muted playsInline preload="metadata" className="w-full h-full object-cover" />
                  )}
                  <MarcasDaGrade p={p} />
                  <button
                    onClick={() => { if (confirm('Excluir esta publicação?')) del.mutate(p.id) }}
                    disabled={del.isPending}
                    className="absolute top-1 right-1 w-6 h-6 rounded-full bg-black/50 flex items-center justify-center text-white active:scale-90"
                    aria-label="Excluir"
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </CardBody>
    </Card>
  )
}
