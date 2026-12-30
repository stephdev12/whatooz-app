/**
 * Resolves dynamic variable mapping value for a given contact.
 */
function resolveMappingValue(
  mapping: any,
  contact: { id?: string; name?: string | null; phone?: string },
  fallbackVal: string,
  orgName: string
): string {
  if (!mapping) return fallbackVal

  if (mapping.source === 'contact_first_name') {
    if (contact.name && contact.name.trim().length > 0) {
      return contact.name.trim().split(' ')[0]
    }
    return mapping.fallback || fallbackVal
  }

  if (mapping.source === 'contact_name') {
    return contact.name || mapping.fallback || fallbackVal
  }

  if (mapping.source === 'contact_phone') {
    return contact.phone || mapping.fallback || fallbackVal
  }

  if (mapping.source === 'organization_name') {
    return orgName
  }

  if (mapping.source === 'custom') {
    return mapping.customText || mapping.fallback || fallbackVal
  }

  return mapping.fallback || contact.name || fallbackVal
}

/**
 * Builds Meta API compliant template components for a single contact.
 */
export function buildComponentsForContact(
  templateComponents: any[],
  variableMappings: Record<string, any>,
  contact: { id?: string; name?: string | null; phone?: string },
  orgName: string
): Array<Record<string, unknown>> | undefined {
  if (!templateComponents || !Array.isArray(templateComponents) || templateComponents.length === 0) {
    const keys = Object.keys(variableMappings)
    if (keys.length === 0) return undefined

    const bodyParams = keys.map(k => ({
      type: 'text',
      text: resolveMappingValue(variableMappings[k], contact, 'Client', orgName)
    }))
    return [{ type: 'body', parameters: bodyParams }]
  }

  const comps: Array<Record<string, unknown>> = []

  for (const comp of templateComponents) {
    const compType = (comp.type || '').toUpperCase()

    // 1. Header (TEXT, IMAGE, VIDEO, DOCUMENT, LOCATION)
    if (compType === 'HEADER') {
      const format = (comp.format || 'TEXT').toUpperCase()
      if (format === 'TEXT') {
        if (comp.text) {
          const matches = comp.text.match(/\{\{([a-zA-Z0-9_-]+)\}\}/g) || []
          if (matches.length > 0) {
            const headerParams = matches.map((placeholder: string, idx: number) => {
              const mapping =
                variableMappings[`header_${placeholder}`] ||
                variableMappings[`header_${idx + 1}`] ||
                variableMappings[placeholder] ||
                variableMappings['header']

              const val = resolveMappingValue(mapping, contact, 'Client', orgName)
              return { type: 'text', text: val || 'Client' }
            })
            comps.push({ type: 'header', parameters: headerParams })
          }
        }
      } else if (['IMAGE', 'VIDEO'].includes(format)) {
        const mediaType = format.toLowerCase()
        const mapping =
          variableMappings['header_media_url'] ||
          variableMappings['header_image_url'] ||
          variableMappings['header_image'] ||
          variableMappings['header']

        let mediaLink = ''
        if (mapping) {
          mediaLink = resolveMappingValue(mapping, contact, '', orgName)
        }
        if (!mediaLink || !mediaLink.startsWith('http')) {
          mediaLink = comp.example?.header_handle?.[0] || comp.example?.header_url?.[0] || ''
        }
        if (!mediaLink || !mediaLink.startsWith('http')) {
          if (mediaType === 'image') {
            mediaLink = 'https://images.unsplash.com/photo-1557804506-669a67965ba0?w=800&q=80'
          } else {
            mediaLink = 'http://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4'
          }
        }

        comps.push({
          type: 'header',
          parameters: [
            {
              type: mediaType,
              [mediaType]: { link: mediaLink }
            }
          ]
        })
      } else if (format === 'DOCUMENT') {
        const mapping =
          variableMappings['header_media_url'] ||
          variableMappings['header_document_url'] ||
          variableMappings['header']

        let mediaLink = ''
        if (mapping) {
          mediaLink = resolveMappingValue(mapping, contact, '', orgName)
        }
        if (!mediaLink || !mediaLink.startsWith('http')) {
          mediaLink = comp.example?.header_handle?.[0] || comp.example?.header_url?.[0] || 'https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf'
        }

        const docFilename =
          resolveMappingValue(variableMappings['header_document_filename'], contact, '', orgName) ||
          comp.example?.header_filename?.[0] ||
          'Document.pdf'

        comps.push({
          type: 'header',
          parameters: [
            {
              type: 'document',
              document: {
                link: mediaLink,
                filename: docFilename,
              }
            }
          ]
        })
      } else if (format === 'LOCATION') {
        const latVal = resolveMappingValue(variableMappings['header_location_latitude'], contact, '4.0510564', orgName)
        const lngVal = resolveMappingValue(variableMappings['header_location_longitude'], contact, '9.7678687', orgName)
        const locName = resolveMappingValue(variableMappings['header_location_name'], contact, orgName || 'Notre établissement', orgName)
        const locAddress = resolveMappingValue(variableMappings['header_location_address'], contact, 'Centre-ville', orgName)

        comps.push({
          type: 'header',
          parameters: [
            {
              type: 'location',
              location: {
                latitude: latVal,
                longitude: lngVal,
                name: locName,
                address: locAddress
              }
            }
          ]
        })
      }
    }

    // 2. Body
    else if (compType === 'BODY') {
      if (comp.text) {
        const matches = comp.text.match(/\{\{([a-zA-Z0-9_-]+)\}\}/g) || []
        if (matches.length > 0) {
          const bodyParams = matches.map((placeholder: string, idx: number) => {
            const mapping =
              variableMappings[`body_${placeholder}`] ||
              variableMappings[`body_${idx + 1}`] ||
              variableMappings[placeholder] ||
              variableMappings[String(idx + 1)]

            const val = resolveMappingValue(mapping, contact, idx === 0 ? 'Cher client' : 'Client', orgName)
            return { type: 'text', text: val || 'Client' }
          })
          comps.push({ type: 'body', parameters: bodyParams })
        }
      }
    }

    // 3. Dynamic Buttons
    else if (compType === 'BUTTONS' && Array.isArray(comp.buttons)) {
      comp.buttons.forEach((btn: any, btnIndex: number) => {
        const btnType = (btn.type || '').toUpperCase()
        if (btnType === 'URL') {
          const isDynamic =
            (btn.url && /\{\{([a-zA-Z0-9_-]+)\}\}/.test(btn.url)) ||
            (Array.isArray(btn.example) && btn.example.length > 0) ||
            btn.url_type === 'DYNAMIC'

          if (isDynamic) {
            const urlMatches = btn.url ? btn.url.match(/\{\{([a-zA-Z0-9_-]+)\}\}/g) : null
            const placeholder = urlMatches ? urlMatches[0] : '{{1}}'

            const mapping =
              variableMappings[`button_${btnIndex}_url`] ||
              variableMappings[`button_${btnIndex}`] ||
              variableMappings[`btn_${btnIndex}`] ||
              variableMappings[`button_${placeholder}`] ||
              variableMappings[placeholder]

            let val = resolveMappingValue(mapping, contact, contact.phone || 'order', orgName)
            if (!val || val.trim().length === 0) {
              val = contact.phone || 'order'
            }

            comps.push({
              type: 'button',
              sub_type: 'url',
              index: String(btnIndex),
              parameters: [{ type: 'text', text: val }]
            })
          }
        } else if (btnType === 'COPY_CODE' || btnType === 'COUPON_CODE') {
          const couponCode =
            resolveMappingValue(variableMappings[`button_${btnIndex}_code`], contact, '', orgName) ||
            btn.example?.[0] ||
            'PROMO'
          comps.push({
            type: 'button',
            sub_type: 'coupon_code',
            index: String(btnIndex),
            parameters: [{ type: 'coupon_code', coupon_code: couponCode }]
          })
        } else if (btnType === 'FLOW') {
          const flowToken =
            resolveMappingValue(variableMappings[`button_${btnIndex}_flow_token`], contact, '', orgName) ||
            `flow_${contact.id || contact.phone || Date.now()}`
          comps.push({
            type: 'button',
            sub_type: 'flow',
            index: String(btnIndex),
            parameters: [
              {
                type: 'action',
                action: {
                  flow_token: flowToken
                }
              }
            ]
          })
        }
      })
    }

    // 4. Carousel Component
    else if (compType === 'CAROUSEL' && Array.isArray(comp.cards)) {
      const cards = comp.cards.map((card: any, cardIdx: number) => {
        const cardComponents: Array<Record<string, unknown>> = []
        const cardSubComponents = card.components || []

        // Card Header (Media)
        const cHeader = cardSubComponents.find((c: any) => c.type?.toUpperCase() === 'HEADER')
        if (cHeader) {
          const cFormat = (cHeader.format || 'IMAGE').toUpperCase()
          if (['IMAGE', 'VIDEO', 'DOCUMENT'].includes(cFormat)) {
            const mediaType = cFormat.toLowerCase()
            const mapping =
              variableMappings[`card_${cardIdx}_media_url`] ||
              variableMappings[`card_${cardIdx}_image`] ||
              variableMappings[`card_${cardIdx}_header`]

            let link = ''
            if (mapping) {
              link = resolveMappingValue(mapping, contact, '', orgName)
            }
            if (!link || !link.startsWith('http')) {
              link = cHeader.example?.header_handle?.[0] || cHeader.example?.header_url?.[0] || ''
            }
            if (!link || !link.startsWith('http')) {
              if (mediaType === 'image') {
                link = 'https://images.unsplash.com/photo-1557804506-669a67965ba0?w=800&q=80'
              } else if (mediaType === 'video') {
                link = 'http://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4'
              } else {
                link = 'https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf'
              }
            }

            cardComponents.push({
              type: 'header',
              parameters: [
                {
                  type: mediaType,
                  [mediaType]: { link }
                }
              ]
            })
          } else if (cFormat === 'TEXT' && cHeader.text) {
            const matches = cHeader.text.match(/\{\{([a-zA-Z0-9_-]+)\}\}/g) || []
            if (matches.length > 0) {
              const headerParams = matches.map((placeholder: string) => {
                const mapping =
                  variableMappings[`card_${cardIdx}_header_${placeholder}`] ||
                  variableMappings[`header_${placeholder}`]
                const val = resolveMappingValue(mapping, contact, 'Client', orgName)
                return { type: 'text', text: val || 'Client' }
              })
              cardComponents.push({ type: 'header', parameters: headerParams })
            }
          }
        }

        // Card Body
        const cBody = cardSubComponents.find((c: any) => c.type?.toUpperCase() === 'BODY')
        if (cBody?.text) {
          const matches = cBody.text.match(/\{\{([a-zA-Z0-9_-]+)\}\}/g) || []
          if (matches.length > 0) {
            const bodyParams = matches.map((placeholder: string, pIdx: number) => {
              const mapping =
                variableMappings[`card_${cardIdx}_body_${placeholder}`] ||
                variableMappings[`card_${cardIdx}_body_${pIdx + 1}`] ||
                variableMappings[`body_${placeholder}`]
              const val = resolveMappingValue(mapping, contact, pIdx === 0 ? 'Cher client' : 'Client', orgName)
              return { type: 'text', text: val || 'Client' }
            })
            cardComponents.push({ type: 'body', parameters: bodyParams })
          }
        }

        // Card Buttons
        const cButtons = cardSubComponents.find((c: any) => c.type?.toUpperCase() === 'BUTTONS')
        if (cButtons?.buttons && Array.isArray(cButtons.buttons)) {
          cButtons.buttons.forEach((btn: any, btnIndex: number) => {
            const btnType = (btn.type || '').toUpperCase()
            if (btnType === 'URL') {
              const isDynamic =
                (btn.url && /\{\{([a-zA-Z0-9_-]+)\}\}/.test(btn.url)) ||
                (Array.isArray(btn.example) && btn.example.length > 0) ||
                btn.url_type === 'DYNAMIC'
              if (isDynamic) {
                const urlMatches = btn.url ? btn.url.match(/\{\{([a-zA-Z0-9_-]+)\}\}/g) : null
                const placeholder = urlMatches ? urlMatches[0] : '{{1}}'
                const mapping =
                  variableMappings[`card_${cardIdx}_button_${btnIndex}_url`] ||
                  variableMappings[`card_${cardIdx}_button_${btnIndex}`] ||
                  variableMappings[`button_${btnIndex}_url`]
                let val = resolveMappingValue(mapping, contact, contact.phone || 'order', orgName)
                if (!val || val.trim().length === 0) {
                  val = contact.phone || 'order'
                }
                cardComponents.push({
                  type: 'button',
                  sub_type: 'url',
                  index: String(btnIndex),
                  parameters: [{ type: 'text', text: val }]
                })
              }
            }
          })
        }

        return {
          card_index: cardIdx,
          components: cardComponents
        }
      })

      comps.push({
        type: 'carousel',
        cards
      })
    }
  }

  return comps.length > 0 ? comps : undefined
}
