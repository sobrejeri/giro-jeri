import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { api } from '../lib/api'
import { useAuth } from '../contexts/AuthContext'
import { chaveDestaques, useDestaques } from '../hooks/useDestaques'
import { capaDoDestaque, itensDoDestaque } from '../lib/destaques'
import StoriesRow from './StoriesRow'
import StoryViewer from './StoryViewer'
import StoryPublisher from './StoryPublisher'

// ── Destaques (stories) ────────────────────────────────
// Autocontido: busca, estado, visualizador e publicação (admin) ficam aqui,
// para poder ser exibido tanto na Home quanto na Descubra.
// `owner`: só os da agência; `soTuriva`: só os da Turiva.
export default function Stories({ className = '', owner = null, soTuriva = false, canManage = null }) {
  const { user } = useAuth()
  // Gerenciar (publicar/excluir): admin sempre; ou o dono do perfil (operador
  // vendo os próprios destaques). `canManage` sobrescreve quando informado.
  const isManager = canManage != null ? canManage : (user?.user_type === 'admin')
  const qc = useQueryClient()

  const todos = useDestaques({ owner, soTuriva })
  // Quem visita só vê o que abre; quem gerencia vê também o que ainda está vazio.
  const queAbrem = todos.map((h) => ({ ...h, stories: itensDoDestaque(h), cover_image_url: capaDoDestaque(h) })).filter((h) => h.stories.length)
  const stories = isManager ? todos.map((h) => ({ ...h, cover_image_url: capaDoDestaque(h) })) : queAbrem

  const [aberto, setAberto]               = useState(null) // id do destaque tocado
  const [showPublisher, setShowPublisher] = useState(false)

  if (stories.length === 0 && !isManager) return null

  return (
    <>
      <div className={`bg-white border-b border-gray-100 ${className}`}>
        <StoriesRow
          highlights={stories}
          onSelect={(i) => {
            const { id } = stories[i]
            if (queAbrem.some((h) => h.id === id)) setAberto(id)
            else setShowPublisher(true)
          }}
          isAdmin={isManager}
          onPublish={() => setShowPublisher(true)}
        />
      </div>

      {queAbrem.some((h) => h.id === aberto) && (
        <StoryViewer
          key={aberto}
          highlights={queAbrem}
          startGroup={queAbrem.findIndex((h) => h.id === aberto)}
          onClose={() => setAberto(null)}
          isAdmin={isManager}
          verified={owner ? 'agencia' : 'admin'}
          onDelete={async (id) => {
            try { await api.deleteStoryItem(id) }
            catch (err) { alert(err?.message || 'Erro ao excluir'); return }
            qc.invalidateQueries({ queryKey: chaveDestaques(owner) })
            setAberto(null)
          }}
        />
      )}

      {showPublisher && (
        <StoryPublisher
          highlights={stories}
          onClose={() => setShowPublisher(false)}
          onPublished={() => qc.invalidateQueries({ queryKey: chaveDestaques(owner) })}
        />
      )}
    </>
  )
}
